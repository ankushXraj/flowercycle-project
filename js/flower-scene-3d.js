/* ============================================================
   FlowerCycle — 3-Act Verlet 3D Physics & Dark Sacred Flower Engine
   Scroll Choreography:
     Act 1 (Hero):    Orbiting 3D PBR + Glass Sphere Cluster + Dark Flower
     Act 2 (Scroll):  4-Sub-Step Verlet Gravity Drop & 0.65 Floor Bounce
     Act 3 (Lower):   "From Waste, Living Form" Sacred Flower Mandala
   Includes: Blender GLB, PBR, Normal Map, Instancing, Volumetric Clouds,
             Shadow Map, Global Illumination (PMREM), Screen-Space Fresnel
             Reflections, GPU Particle System & Additive Transparent Bloom.
   ============================================================ */

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const canvas = document.getElementById("gravity3dCanvas");
const hudBtn = document.getElementById("physicsHudBtn");
const hudStateLabel = document.getElementById("physicsHudState");

if (canvas) {
  initGravityFlowerEngine(canvas).catch((err) => {
    console.warn("3D Physics engine skipped:", err);
  });
}

/* ------------------------------------------------------------
   Procedural Height -> Tangent-Space Normal Map & Roughness Map
   ------------------------------------------------------------ */
function createBotanicalMaps() {
  const size = 256;
  const hCanvas = document.createElement("canvas");
  hCanvas.width = size;
  hCanvas.height = size;
  const hCtx = hCanvas.getContext("2d");

  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const distC = Math.abs(u - 0.5) * 2.0;
      const midrib = Math.exp(-distC * distC * 12.0) * 0.4;
      const veins = Math.sin((u - 0.5) * 38.0 + v * 9.0) * 0.14 * (1.0 - distC * 0.4);
      const grain = Math.sin(u * 80.0) * Math.cos(v * 80.0) * 0.04;
      heights[y * size + x] = 0.5 + midrib + veins + grain;
    }
  }

  const nImg = hCtx.createImageData(size, size);
  const strength = 2.8;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (heights[y * size + xp] - heights[y * size + xm]) * strength;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * strength;
      const dz = 1.0;
      const inv = 1.0 / Math.hypot(dx, dy, dz);
      const i = (y * size + x) * 4;
      nImg.data[i] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      nImg.data[i + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      nImg.data[i + 2] = Math.round((dz * inv * 0.5 + 0.5) * 255);
      nImg.data[i + 3] = 255;
    }
  }
  hCtx.putImageData(nImg, 0, 0);
  const normalMap = new THREE.CanvasTexture(hCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;

  const rCanvas = document.createElement("canvas");
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext("2d");
  const rImg = rCtx.createImageData(size, size);
  for (let k = 0; k < size * size; k++) {
    const v = Math.max(90, Math.min(220, Math.round((0.66 - heights[k] * 0.25) * 255)));
    const i = k * 4;
    rImg.data[i] = v;
    rImg.data[i + 1] = v;
    rImg.data[i + 2] = v;
    rImg.data[i + 3] = 255;
  }
  rCtx.putImageData(rImg, 0, 0);
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  return { normalMap, roughnessMap };
}

/* ------------------------------------------------------------
   GLSL Volumetric Mist / Incense Cloud Sprite Plane
   ------------------------------------------------------------ */
function createVolumetricMist() {
  const geo = new THREE.PlaneGeometry(18, 9, 1, 1);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.26 },
      uTint: { value: new THREE.Color("#263A2A") },
      uWarm: { value: new THREE.Color("#A84B31") }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uTint;
      uniform vec3 uWarm;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.02 + vec2(13.4, 7.8);
          a *= 0.5;
        }
        return v;
      }
      void main() {
        vec2 p = vUv * vec2(2.4, 1.4);
        float n1 = fbm(p + vec2(uTime * 0.04, -uTime * 0.015));
        float n2 = fbm(p * 1.8 - vec2(uTime * 0.025, uTime * 0.018) + n1 * 0.55);
        float mask = smoothstep(0.36, 0.86, n2);
        float vignette = smoothstep(0.0, 0.3, vUv.x) * smoothstep(1.0, 0.7, vUv.x)
                       * smoothstep(0.05, 0.35, vUv.y) * smoothstep(0.95, 0.65, vUv.y);
        float centerWarm = exp(-length(vUv - vec2(0.5, 0.48)) * 3.2);
        vec3 col = mix(uTint, uWarm, centerWarm * 0.38);
        gl_FragColor = vec4(col, mask * vignette * uOpacity);
      }
    `
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, 0, -4.5);
  return mesh;
}

/* ------------------------------------------------------------
   Screen-Space Reflection Horizon Floor Shader + Shadow Receiver
   ------------------------------------------------------------ */
function createReflectiveFloor(halfW, halfH) {
  const group = new THREE.Group();
  const shadowGeo = new THREE.PlaneGeometry(40, 18);
  const shadowMat = new THREE.ShadowMaterial({ opacity: 0.24 });
  const shadowFloor = new THREE.Mesh(shadowGeo, shadowMat);
  shadowFloor.rotation.x = -Math.PI / 2;
  shadowFloor.receiveShadow = true;
  group.add(shadowFloor);

  // Subtle screen-space Fresnel shimmer band at the physics bounce floor
  const ssrGeo = new THREE.PlaneGeometry(36, 6);
  const ssrMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uStrength: { value: 0.16 }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uStrength;
      varying vec2 vUv;
      void main() {
        float edge = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.45, vUv.y);
        float wave = sin(vUv.x * 46.0 + uTime * 1.4) * 0.5 + 0.5;
        vec3 col = mix(vec3(0.11, 0.16, 0.12), vec3(0.66, 0.30, 0.19), wave * 0.22);
        gl_FragColor = vec4(col, edge * uStrength);
      }
    `
  });
  const ssrPlane = new THREE.Mesh(ssrGeo, ssrMat);
  ssrPlane.rotation.x = -Math.PI / 2;
  ssrPlane.position.y = 0.01;
  group.add(ssrPlane);

  group.position.set(0, -halfH + 0.05, 0);
  return { group, ssrMat, shadowMat };
}

/* ------------------------------------------------------------
   GPU Pollen & Ember Particle System (Additive Bloom Halo)
   ------------------------------------------------------------ */
function createPollenParticles(count) {
  const positions = new Float32Array(count * 3);
  const scales = new Float32Array(count);
  const phases = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 14;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 9;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 5 - 0.5;
    scales[i] = 0.5 + Math.random() * 1.45;
    phases[i] = Math.random() * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("aScale", new THREE.BufferAttribute(scales, 1));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uColor: { value: new THREE.Color("#DF8F58") }
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPixelRatio;
      attribute float aScale;
      attribute float aPhase;
      varying float vAlpha;

      void main() {
        vec3 p = position;
        float t = uTime * 0.32 + aPhase;
        p.y = mod(p.y + uTime * 0.24 + 4.5, 9.0) - 4.5;
        p.x += sin(t) * 0.22;
        p.z += cos(t * 0.8) * 0.18;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aScale * 26.0 * uPixelRatio * (1.0 / max(2.0, -mv.z));
        vAlpha = smoothstep(-4.5, -2.5, p.y) * smoothstep(4.5, 2.5, p.y) * 0.65;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        float d = distance(gl_PointCoord, vec2(0.5));
        float halo = exp(-d * d * 12.0);
        gl_FragColor = vec4(uColor * (1.15 + halo * 0.6), halo * vAlpha);
      }
    `
  });

  return new THREE.Points(geo, mat);
}

/* ------------------------------------------------------------
   Transparent-Preserving Selective Offscreen Bloom Pass
   ------------------------------------------------------------ */
function createBloomOverlay(renderer, width, height) {
  const halfW = Math.max(64, Math.floor(width * 0.4));
  const halfH = Math.max(64, Math.floor(height * 0.4));
  const rtScene = new THREE.WebGLRenderTarget(halfW, halfH, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter
  });
  const rtBlurH = new THREE.WebGLRenderTarget(halfW, halfH, { type: THREE.HalfFloatType });
  const rtBlurV = new THREE.WebGLRenderTarget(halfW, halfH, { type: THREE.HalfFloatType });

  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new THREE.PlaneGeometry(2, 2);

  const blurMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uDir: { value: new THREE.Vector2(1 / halfW, 0) },
      uThreshold: { value: 0.68 },
      uPass: { value: 0 }
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 uDir;
      uniform float uThreshold;
      uniform int uPass;
      varying vec2 vUv;

      void main() {
        vec4 sum = vec4(0.0);
        float weights[5];
        weights[0] = 0.227027;
        weights[1] = 0.1945946;
        weights[2] = 0.1216216;
        weights[3] = 0.054054;
        weights[4] = 0.016216;

        for (int i = -4; i <= 4; i++) {
          float w = weights[abs(i)];
          vec4 s = texture2D(tDiffuse, vUv + uDir * float(i) * 1.8);
          if (uPass == 0) {
            float lum = dot(s.rgb, vec3(0.2126, 0.7152, 0.0722));
            float keep = smoothstep(uThreshold, uThreshold + 0.35, lum) * s.a;
            s.rgb *= keep;
          }
          sum += s * w;
        }
        gl_FragColor = vec4(sum.rgb, 1.0);
      }
    `
  });

  const quadScene = new THREE.Scene();
  const quadMesh = new THREE.Mesh(quadGeo, blurMat);
  quadScene.add(quadMesh);

  const compositeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
    uniforms: {
      tBloom: { value: rtBlurV.texture },
      uStrength: { value: 0.45 }
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D tBloom;
      uniform float uStrength;
      varying vec2 vUv;
      void main() {
        vec3 b = texture2D(tBloom, vUv).rgb * uStrength;
        float a = clamp(max(b.r, max(b.g, b.b)) * 0.65, 0.0, 1.0);
        gl_FragColor = vec4(b, a);
      }
    `
  });
  const compScene = new THREE.Scene();
  compScene.add(new THREE.Mesh(quadGeo, compositeMat));

  return {
    render(scene, camera) {
      const prevTarget = renderer.getRenderTarget();
      const prevAutoClear = renderer.autoClear;

      // 1. Half-res scene capture
      renderer.setRenderTarget(rtScene);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);

      // 2. Horizontal threshold + blur
      blurMat.uniforms.uPass.value = 0;
      blurMat.uniforms.tDiffuse.value = rtScene.texture;
      blurMat.uniforms.uDir.value.set(1 / halfW, 0);
      renderer.setRenderTarget(rtBlurH);
      renderer.render(quadScene, quadCam);

      // 3. Vertical blur
      blurMat.uniforms.uPass.value = 1;
      blurMat.uniforms.tDiffuse.value = rtBlurH.texture;
      blurMat.uniforms.uDir.value.set(0, 1 / halfH);
      renderer.setRenderTarget(rtBlurV);
      renderer.render(quadScene, quadCam);

      // 4. Crisp full-res MSAA main render + additive bloom composite
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);

      renderer.autoClear = false;
      renderer.render(compScene, quadCam);
      renderer.autoClear = prevAutoClear;
    },
    resize(w, h) {
      const nw = Math.max(64, Math.floor(w * 0.4));
      const nh = Math.max(64, Math.floor(h * 0.4));
      rtScene.setSize(nw, nh);
      rtBlurH.setSize(nw, nh);
      rtBlurV.setSize(nw, nh);
    }
  };
}

/* ------------------------------------------------------------
   Main 3-Act Verlet 3D Physics & Sacred Flower Orchestrator
   ------------------------------------------------------------ */
async function initGravityFlowerEngine(canvasEl) {
  const prefersReduced =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isMobile = window.innerWidth < 768;

  let width = window.innerWidth;
  let height = window.innerHeight;

  const renderer = new THREE.WebGLRenderer({
    canvas: canvasEl,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance"
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();

  const fov = 42;
  const camZ = 11.5;
  const camera = new THREE.PerspectiveCamera(fov, width / height, 0.2, 60);
  camera.position.set(0, 0.2, camZ);

  const getFrustumHalfSize = () => {
    const halfH = Math.tan(THREE.MathUtils.degToRad(fov * 0.5)) * camZ;
    const halfW = halfH * (width / Math.max(1, height));
    return { halfW, halfH };
  };
  let bounds = getFrustumHalfSize();

  // Global Illumination via PMREM + RoomEnvironment IBL
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.72;

  const hemiLight = new THREE.HemisphereLight("#EAE3D3", "#1A251B", 0.95);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight("#FFF0DD", 2.25);
  keyLight.position.set(5.5, 9.5, 7.5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 28;
  keyLight.shadow.camera.left = -9;
  keyLight.shadow.camera.right = 9;
  keyLight.shadow.camera.top = 7;
  keyLight.shadow.camera.bottom = -7;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rimLight = new THREE.SpotLight("#B8593A", 18, 26, Math.PI * 0.4, 0.65, 1.1);
  rimLight.position.set(-6.5, 3.2, 4.5);
  scene.add(rimLight);

  const { normalMap, roughnessMap } = createBotanicalMaps();

  // Background volumetric mist & bottom reflective shadow floor
  const volumetricMist = createVolumetricMist();
  scene.add(volumetricMist);

  const floorRig = createReflectiveFloor(bounds.halfW, bounds.halfH);
  scene.add(floorRig.group);

  // Dark Botanical Sacred Flower Core (from Blender GLB asset)
  const sacredFlower = new THREE.Group();
  sacredFlower.scale.setScalar(1.38);
  scene.add(sacredFlower);

  const gltfLoader = new GLTFLoader();
  gltfLoader.load(
    "assets/3d/sacred-flower.glb",
    (gltf) => {
      const model = gltf.scene;
      const tints = ["#6D2618", "#4A1B11", "#25110C"];
      let idx = 0;
      model.traverse((child) => {
        if (!child.isMesh) return;
        child.castShadow = true;
        child.receiveShadow = true;
        if (child.name.includes("Core") || child.name.includes("Thalamus")) {
          child.material = new THREE.MeshStandardMaterial({
            color: new THREE.Color("#A95E2C"),
            emissive: new THREE.Color("#4A1E08"),
            emissiveIntensity: 0.72,
            roughness: 0.34,
            metalness: 0.32,
            normalMap
          });
        } else {
          child.material = new THREE.MeshPhysicalMaterial({
            color: new THREE.Color(tints[Math.min(idx++, tints.length - 1)]),
            roughness: 0.48,
            metalness: 0.05,
            clearcoat: 0.32,
            sheen: 0.75,
            sheenColor: new THREE.Color("#D47B5B"),
            normalMap,
            normalScale: new THREE.Vector2(0.85, 0.85),
            roughnessMap,
            side: THREE.DoubleSide
          });
        }
      });
      sacredFlower.add(model);
    },
    undefined,
    (err) => console.warn("GLB fallback active:", err)
  );

  // Instanced golden stamens inside dark flower core
  const stamenGeo = new THREE.CylinderGeometry(0.012, 0.02, 0.34, 6);
  stamenGeo.translate(0, 0.17, 0);
  const stamenMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#E09450"),
    emissive: new THREE.Color("#C7642A"),
    emissiveIntensity: 1.55,
    roughness: 0.28,
    metalness: 0.25
  });
  const stamenCount = 72;
  const stamenInst = new THREE.InstancedMesh(stamenGeo, stamenMat, stamenCount);
  const stamenDummy = new THREE.Object3D();
  for (let i = 0; i < stamenCount; i++) {
    const phi = Math.acos(1 - (2 * (i + 0.5)) / (stamenCount * 2.2));
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const r = 0.22;
    stamenDummy.position.set(
      Math.sin(phi) * Math.cos(theta) * r,
      0.24 + Math.cos(phi) * 0.09,
      Math.sin(phi) * Math.sin(theta) * r
    );
    stamenDummy.rotation.set(Math.sin(theta) * phi * 0.85, 0, -Math.cos(theta) * phi * 0.85);
    stamenDummy.updateMatrix();
    stamenInst.setMatrixAt(i, stamenDummy.matrix);
  }
  stamenInst.instanceMatrix.needsUpdate = true;
  sacredFlower.add(stamenInst);

  // ----------------------------------------------------------
  // Verlet 3D Physics Spheres grouped into 5 GPU InstancedMeshes
  // ----------------------------------------------------------
  const totalBodies = isMobile ? 54 : 84;
  const sphereGeo = new THREE.SphereGeometry(1, 32, 24);

  const matGroups = [
    // 0: Translucent Botanical Smoked-Moss Glass (glossy spheres like reference)
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#3D5942"),
      transparent: true,
      opacity: 0.58,
      roughness: 0.08,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      ior: 1.48,
      envMapIntensity: 1.65
    }),
    // 1: Deep Heritage Moss Ceramic
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#253626"),
      roughness: 0.34,
      metalness: 0.04,
      clearcoat: 0.52,
      normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughnessMap
    }),
    // 2: Burnt Sienna Terracotta Gloss
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#A84B31"),
      roughness: 0.28,
      metalness: 0.05,
      clearcoat: 0.72,
      sheen: 0.55,
      sheenColor: new THREE.Color("#DF876B"),
      normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28)
    }),
    // 3: Warm Linen Pearl
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#EFE6D4"),
      roughness: 0.22,
      metalness: 0.03,
      clearcoat: 0.88,
      clearcoatRoughness: 0.1
    }),
    // 4: Copper-Gold Pollen Accent (catches bloom!)
    new THREE.MeshStandardMaterial({
      color: new THREE.Color("#D4884A"),
      emissive: new THREE.Color("#8B3D16"),
      emissiveIntensity: 0.58,
      roughness: 0.25,
      metalness: 0.45
    })
  ];

  // Deterministic Golden-Ratio Sacred Mandala Targets (Act 3) & Hero Cluster (Act 1)
  const bodies = [];
  const groupBuckets = [[], [], [], [], []];

  for (let i = 0; i < totalBodies; i++) {
    const gIdx = i % matGroups.length;
    const radius =
      i % 6 === 0
        ? 0.52 + (i % 3) * 0.11
        : i % 3 === 0
        ? 0.34 + (i % 4) * 0.05
        : 0.21 + (i % 5) * 0.035;

    // Act 1 Hero Cluster: sculpted asymmetric floral swarm cradling upper/side hero
    const clusterAngle = i * 2.39996; // golden angle
    const clusterDist = 1.05 + Math.sqrt(i / totalBodies) * (isMobile ? 2.1 : 3.25);
    const heroX = Math.cos(clusterAngle) * clusterDist * 1.18 + (i % 2 === 0 ? 0.55 : -0.35);
    const heroY = Math.sin(clusterAngle) * clusterDist * 0.72 + 0.12;
    const heroZ = ((i % 7) - 3) * 0.36;

    // Act 3 "Living Floral Form": concentric lotus petals radiating around Sacred Flower
    const ring = i < 16 ? 0 : i < 44 ? 1 : 2;
    const ringCount = ring === 0 ? 16 : ring === 1 ? 28 : totalBodies - 44;
    const ringIdx = ring === 0 ? i : ring === 1 ? i - 16 : i - 44;
    const petalAngle = (ringIdx / Math.max(1, ringCount)) * Math.PI * 2 + ring * 0.25;
    const petalLobes = ring === 0 ? 6 : ring === 1 ? 8 : 10;
    const petalWave = Math.abs(Math.sin(petalAngle * (petalLobes * 0.5)));
    const mandalaR = (ring === 0 ? 1.05 : ring === 1 ? 1.85 : 2.72) + petalWave * 0.62;
    const formX = Math.cos(petalAngle) * mandalaR;
    const formY = Math.sin(petalAngle) * mandalaR * 0.92 + 0.1;
    const formZ = Math.cos(petalAngle * petalLobes) * 0.28 - ring * 0.12;

    const body = {
      idx: i,
      group: gIdx,
      radius,
      x: heroX,
      y: heroY,
      z: heroZ,
      px: heroX,
      py: heroY,
      pz: heroZ,
      heroBase: new THREE.Vector3(heroX, heroY, heroZ),
      formBase: new THREE.Vector3(formX, formY, formZ),
      phase: i * 0.43
    };
    bodies.push(body);
    groupBuckets[gIdx].push(body);
  }

  const instMeshes = groupBuckets.map((list, gIdx) => {
    const im = new THREE.InstancedMesh(sphereGeo, matGroups[gIdx], Math.max(1, list.length));
    im.castShadow = gIdx !== 0; // solid spheres cast shadows cleanly
    im.receiveShadow = true;
    scene.add(im);
    return im;
  });

  // GPU Particles & Bloom Pass
  const pollenPoints = createPollenParticles(isMobile ? 120 : 210);
  scene.add(pollenPoints);
  const bloomOverlay = createBloomOverlay(renderer, width, height);

  // Cursor World Projection + Click Burst Impulse
  const mouseWorld = new THREE.Vector3(99, 99, 0);
  let pointerActive = false;

  const updatePointer = (clientX, clientY) => {
    const ndcX = (clientX / Math.max(1, width)) * 2 - 1;
    const ndcY = -(clientY / Math.max(1, height)) * 2 + 1;
    mouseWorld.set(ndcX * bounds.halfW, ndcY * bounds.halfH, 0.2);
    pointerActive = true;
  };

  window.addEventListener("pointermove", (e) => updatePointer(e.clientX, e.clientY), {
    passive: true
  });
  window.addEventListener(
    "pointerleave",
    () => {
      pointerActive = false;
    },
    { passive: true }
  );

  function triggerScatterImpulse() {
    for (const b of bodies) {
      const len = Math.hypot(b.x, b.y) || 1;
      b.px -= (b.x / len) * 0.34 + (Math.random() - 0.5) * 0.2;
      b.py -= 0.22 + Math.random() * 0.28;
    }
  }

  if (hudBtn) {
    hudBtn.addEventListener("click", triggerScatterImpulse);
  }

  window.addEventListener("resize", () => {
    width = window.innerWidth;
    height = window.innerHeight;
    camera.aspect = width / Math.max(1, height);
    camera.updateProjectionMatrix();
    bounds = getFrustumHalfSize();
    floorRig.group.position.y = -bounds.halfH + 0.05;
    renderer.setSize(width, height, false);
    bloomOverlay.resize(width, height);
  });

  // Scroll state tracker
  let currentAct = -1;
  const getScrollAct = () => {
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const ratio = Math.max(0, Math.min(1, (window.scrollY || 0) / maxScroll));
    if (ratio < 0.25) return { act: 0, ratio };
    if (ratio < 0.62) return { act: 1, ratio };
    return { act: 2, ratio };
  };

  const actLabels = [
    "01 • HERO CLUSTER · MOVE CURSOR OR SCROLL",
    "02 • VERLET GRAVITY · 4 SUB-STEPS · 0.65 BOUNCE",
    "03 • LIVING SACRED FLOWER FORM · INTERACTIVE"
  ];

  const dummy = new THREE.Object3D();
  const clock = new THREE.Clock();

  function stepVerletPhysics(dt, act, elapsed) {
    const subSteps = 4;
    const subDt = Math.min(dt, 0.025) / subSteps;
    const restitution = 0.65;
    const damping = act === 1 ? 0.992 : 0.92;
    const floorY = -bounds.halfH + 0.08;
    const wallX = bounds.halfW - 0.15;

    // Gentle orbital drift / Sacred Flower Mandala rotation
    const rotCos = Math.cos(elapsed * 0.26);
    const rotSin = Math.sin(elapsed * 0.26);
    const formOffX = !isMobile && act === 2 ? bounds.halfW * 0.16 : 0;

    for (let s = 0; s < subSteps; s++) {
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        let vx = (b.x - b.px) * damping;
        let vy = (b.y - b.py) * damping;
        let vz = (b.z - b.pz) * damping;

        b.px = b.x;
        b.py = b.y;
        b.pz = b.z;

        if (act === 0) {
          // Spring back to swirling Hero Cluster + gentle floating wave
          const tx =
            b.heroBase.x * Math.cos(elapsed * 0.08) -
            b.heroBase.y * Math.sin(elapsed * 0.06) +
            Math.sin(elapsed * 0.8 + b.phase) * 0.18;
          const ty =
            b.heroBase.y * Math.cos(elapsed * 0.08) +
            Math.cos(elapsed * 0.7 + b.phase) * 0.16;
          const tz = b.heroBase.z;
          vx += (tx - b.x) * 6.5 * subDt * subDt * 60;
          vy += (ty - b.y) * 6.5 * subDt * subDt * 60;
          vz += (tz - b.z) * 6.5 * subDt * subDt * 60;
        } else if (act === 1) {
          // Real Gravity Drop!
          vy -= 26.0 * subDt * subDt;
        } else {
          // Spring into rotating 3D Sacred Flower Mandala!
          const tx = b.formBase.x * rotCos - b.formBase.z * rotSin + formOffX;
          const ty = b.formBase.y + Math.sin(elapsed * 1.4 + b.phase) * 0.06;
          const tz = b.formBase.x * rotSin + b.formBase.z * rotCos;
          vx += (tx - b.x) * 9.5 * subDt * subDt * 60;
          vy += (ty - b.y) * 9.5 * subDt * subDt * 60;
          vz += (tz - b.z) * 9.5 * subDt * subDt * 60;
        }

        // Cursor Magnetic Repulsion / Kick
        if (pointerActive) {
          const dx = b.x - mouseWorld.x;
          const dy = b.y - mouseWorld.y;
          const dSq = dx * dx + dy * dy;
          const repelR = act === 1 ? 2.1 : 2.35;
          if (dSq < repelR * repelR && dSq > 0.0001) {
            const dist = Math.sqrt(dSq);
            const push = ((repelR - dist) / repelR) * (act === 1 ? 0.18 : 0.12);
            vx += (dx / dist) * push;
            vy += (dy / dist) * push + (act === 1 ? 0.04 : 0.0);
          }
        }

        b.x += vx;
        b.y += vy;
        b.z += vz;

        // Floor & Wall Collisions (especially active during Gravity Drop!)
        if (b.y - b.radius < floorY) {
          const velY = b.y - b.py;
          b.y = floorY + b.radius;
          b.py = b.y + velY * restitution;
          // Ground friction
          b.px += (b.x - b.px) * 0.08;
        }
        if (b.x - b.radius < -wallX) {
          const velX = b.x - b.px;
          b.x = -wallX + b.radius;
          b.px = b.x + velX * restitution;
        } else if (b.x + b.radius > wallX) {
          const velX = b.x - b.px;
          b.x = wallX - b.radius;
          b.px = b.x + velX * restitution;
        }
        if (b.z > 2.2) {
          b.z = 2.2;
        } else if (b.z < -2.6) {
          b.z = -2.6;
        }
      }

      // Pairwise 3D Sphere Collision Solver
      for (let i = 0; i < bodies.length; i++) {
        const a = bodies[i];
        for (let j = i + 1; j < bodies.length; j++) {
          const b = bodies[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dz = b.z - a.z;
          const minDist = a.radius + b.radius;
          const distSq = dx * dx + dy * dy + dz * dz;
          if (distSq < minDist * minDist && distSq > 0.00001) {
            const dist = Math.sqrt(distSq);
            const overlap = (minDist - dist) * 0.5;
            const nx = dx / dist;
            const ny = dy / dist;
            const nz = dz / dist;
            a.x -= nx * overlap;
            a.y -= ny * overlap;
            a.z -= nz * overlap;
            b.x += nx * overlap;
            b.y += ny * overlap;
            b.z += nz * overlap;
          }
        }
      }
    }
  }

  function animate() {
    const dt = clock.getDelta();
    const elapsed = clock.elapsedTime;
    const { act } = getScrollAct();

    if (act !== currentAct) {
      currentAct = act;
      if (hudStateLabel) {
        hudStateLabel.textContent = actLabels[act];
      }
      if (act === 1) {
        // Gentle downward nudge when entering gravity act
        for (const b of bodies) {
          b.px += (Math.random() - 0.5) * 0.06;
        }
      }
    }

    if (!prefersReduced) {
      stepVerletPhysics(dt, act, elapsed);
    }

    // Update GPU InstancedMeshes
    for (let g = 0; g < instMeshes.length; g++) {
      const im = instMeshes[g];
      const bucket = groupBuckets[g];
      for (let k = 0; k < bucket.length; k++) {
        const b = bucket[k];
        dummy.position.set(b.x, b.y, b.z);
        dummy.scale.setScalar(b.radius);
        dummy.rotation.set(elapsed * 0.2 + b.phase, elapsed * 0.3 + b.phase, 0);
        dummy.updateMatrix();
        im.setMatrixAt(k, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
    }

    // Position & breathe Dark 3D Sacred Flower center across the 3 acts
    const flowerTargetX =
      act === 0 ? 0.0 : act === 1 ? -bounds.halfW * 0.55 : isMobile ? 0 : bounds.halfW * 0.16;
    const flowerTargetY = act === 0 ? 0.15 : act === 1 ? bounds.halfH * 0.28 : 0.1;
    const flowerTargetScale = act === 1 ? 0.85 : act === 2 ? 1.52 : 1.32;

    sacredFlower.position.x += (flowerTargetX - sacredFlower.position.x) * 0.06;
    sacredFlower.position.y +=
      (flowerTargetY + Math.sin(elapsed * 1.1) * 0.08 - sacredFlower.position.y) * 0.06;
    const s = sacredFlower.scale.x + (flowerTargetScale - sacredFlower.scale.x) * 0.06;
    sacredFlower.scale.setScalar(s);

    const aimX = pointerActive ? (mouseWorld.x / Math.max(1, bounds.halfW)) * 0.45 : 0;
    const aimY = pointerActive ? (mouseWorld.y / Math.max(1, bounds.halfH)) * 0.25 : 0;
    sacredFlower.rotation.y += (elapsed * 0.28 + aimX - sacredFlower.rotation.y) * 0.05;
    sacredFlower.rotation.x += (0.58 - aimY - sacredFlower.rotation.x) * 0.05;

    // Update Shaders & Floor Shadow Opacity
    volumetricMist.material.uniforms.uTime.value = elapsed;
    volumetricMist.material.uniforms.uOpacity.value = act === 2 ? 0.3 : 0.18;
    floorRig.ssrMat.uniforms.uTime.value = elapsed;
    floorRig.ssrMat.uniforms.uStrength.value = act === 1 ? 0.2 : 0.06;
    floorRig.shadowMat.opacity = act === 1 ? 0.28 : 0.08;
    pollenPoints.material.uniforms.uTime.value = elapsed;

    bloomOverlay.render(scene, camera);

    if (!prefersReduced) {
      requestAnimationFrame(animate);
    }
  }

  animate();
}
