/* ============================================================
   FlowerCycle — Real-Time Dark 3D Sacred Flower Engine
   Three.js WebGL2 Pipeline:
   1. Blender-compatible GLTF/GLB Asset (assets/3d/sacred-flower.glb)
   2. PBR Materials (MeshPhysicalMaterial: sheen, clearcoat, roughness)
   3. Procedural Tangent-Space Normal Map (petal veins & basalt relief)
   4. GPU Instancing (InstancedMesh sepals, orbiting petals & stamens)
   5. Volumetric Clouds (GLSL FBM ray-layered mist shader)
   6. Shadow Map (PCFSoftShadowMap 2048x2048 self & ground shadows)
   7. Global Illumination (PMREM RoomEnvironment IBL + Hemisphere bounce)
   8. Screen Space Reflections (Planar Reflector + SSR Fresnel ShaderPass)
   9. Particle System (GPU rising pollen & ember Points shader)
   10. Filmic Bloom (EffectComposer + UnrealBloomPass + OutputPass)
   ============================================================ */

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

const canvas = document.getElementById("heroFlowerCanvas");
const metaBadge = document.getElementById("hero3dMeta");

if (canvas) {
  initFlowerScene(canvas).catch((err) => {
    console.warn("3D scene fallback activated:", err);
  });
}

/* ------------------------------------------------------------
   Procedural Height -> Tangent-Space Normal Map & Roughness Map
   ------------------------------------------------------------ */
function createPetalMaps() {
  const size = 256;
  const hCanvas = document.createElement("canvas");
  hCanvas.width = size;
  hCanvas.height = size;
  const hCtx = hCanvas.getContext("2d");

  const heightData = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const centerDist = Math.abs(u - 0.5) * 2.0;
      const midrib = Math.exp(-centerDist * centerDist * 14.0) * 0.42;
      const veins = Math.sin((u - 0.5) * 44.0 + v * 10.0) * 0.16 * (1.0 - centerDist * 0.4);
      const microCell = Math.sin(u * 90.0) * Math.cos(v * 90.0) * 0.05;
      heightData[y * size + x] = 0.5 + midrib + veins + microCell;
    }
  }

  // Normal map canvas
  const nImg = hCtx.createImageData(size, size);
  const strength = 3.2;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (heightData[y * size + xp] - heightData[y * size + xm]) * strength;
      const dy = (heightData[yp * size + x] - heightData[ym * size + x]) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);
      const i = (y * size + x) * 4;
      nImg.data[i] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      nImg.data[i + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      nImg.data[i + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      nImg.data[i + 3] = 255;
    }
  }
  hCtx.putImageData(nImg, 0, 0);
  const normalMap = new THREE.CanvasTexture(hCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;

  // Roughness map canvas
  const rCanvas = document.createElement("canvas");
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext("2d");
  const rImg = rCtx.createImageData(size, size);
  for (let k = 0; k < size * size; k++) {
    const val = Math.max(95, Math.min(220, Math.round((0.68 - heightData[k] * 0.25) * 255)));
    const i = k * 4;
    rImg.data[i] = val;
    rImg.data[i + 1] = val;
    rImg.data[i + 2] = val;
    rImg.data[i + 3] = 255;
  }
  rCtx.putImageData(rImg, 0, 0);
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  return { normalMap, roughnessMap };
}

/* ------------------------------------------------------------
   Custom GLSL Screen-Space Reflection (SSR) Post-Pass
   Computes fresnel-weighted screen-UV water-plane reflection
   of the bloom-lit scene buffer before UnrealBloomPass.
   ------------------------------------------------------------ */
const ScreenSpaceReflectionShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uIntensity: { value: 0.22 }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uIntensity;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);

      // Lower reflective water/stone horizon zone (uv.y < 0.36)
      float zone = smoothstep(0.38, 0.04, vUv.y);
      float ripple = sin(vUv.x * 58.0 + uTime * 1.1) * cos(vUv.y * 92.0 - uTime * 0.8) * 0.0035 * zone;

      // Mirror vertical sample coordinate in screen space
      vec2 reflUv = vec2(clamp(vUv.x + ripple, 0.01, 0.99), clamp(0.72 - vUv.y + ripple * 0.6, 0.01, 0.98));
      vec3 refl = texture2D(tDiffuse, reflUv).rgb;

      // Fresnel graze emphasis toward horizon & edges
      float fresnel = pow(1.0 - clamp(vUv.y * 1.8, 0.0, 1.0), 2.0);
      vec3 combined = base.rgb + refl * zone * fresnel * uIntensity;

      gl_FragColor = vec4(combined, base.a);
    }
  `
};

/* ------------------------------------------------------------
   GLSL Volumetric Cloud & Sacred Mist Layer Shader
   ------------------------------------------------------------ */
function createVolumetricCloudsMesh() {
  const geo = new THREE.PlaneGeometry(16, 7.5, 1, 1);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color("#142218") },
      uColorB: { value: new THREE.Color("#2D3B2A") },
      uWarmRim: { value: new THREE.Color("#6B3221") }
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
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform vec3 uWarmRim;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.04 + vec2(17.1, 9.2);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 uv = vUv * vec2(2.6, 1.4);
        float n1 = fbm(uv + vec2(uTime * 0.035, -uTime * 0.012));
        float n2 = fbm(uv * 1.7 - vec2(uTime * 0.02, uTime * 0.015) + n1 * 0.65);
        float density = smoothstep(0.32, 0.85, n2);

        float edgeFade = smoothstep(0.0, 0.28, vUv.x) * smoothstep(1.0, 0.72, vUv.x)
                       * smoothstep(0.02, 0.35, vUv.y) * smoothstep(1.0, 0.58, vUv.y);
        float centerLight = exp(-length(vUv - vec2(0.5, 0.45)) * 2.8);

        vec3 col = mix(uColorA, uColorB, n1);
        col = mix(col, uWarmRim, centerLight * 0.48);

        gl_FragColor = vec4(col, density * edgeFade * 0.62);
      }
    `
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, 1.35, -3.6);
  return mesh;
}

/* ------------------------------------------------------------
   Instanced Botanical Petals & Golden Stamen Filaments
   ------------------------------------------------------------ */
function buildInstancedFlora(normalMap, roughnessMap) {
  const group = new THREE.Group();

  // Instanced orbiting dried petals & outer calyx ring (64 instances)
  const petalGeo = new THREE.ConeGeometry(0.16, 0.62, 7, 4, true);
  petalGeo.scale(1.15, 1.0, 0.28);
  petalGeo.translate(0, 0.31, 0);

  const calyxMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#253626"),
    roughness: 0.62,
    metalness: 0.05,
    sheen: 0.65,
    sheenColor: new THREE.Color("#8B432C"),
    normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap,
    side: THREE.DoubleSide
  });

  const countPetals = 64;
  const instancedPetals = new THREE.InstancedMesh(petalGeo, calyxMat, countPetals);
  instancedPetals.castShadow = true;
  instancedPetals.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const orbitalMeta = [];
  for (let i = 0; i < countPetals; i++) {
    if (i < 24) {
      // Base dark sepal crown directly beneath the GLB flower
      const angle = (i / 24) * Math.PI * 2;
      const radius = 0.42;
      dummy.position.set(Math.cos(angle) * radius, 0.22, Math.sin(angle) * radius);
      dummy.rotation.set(1.22, -angle + Math.PI * 0.5, 0);
      dummy.scale.set(1.1, 1.25, 1.0);
      orbitalMeta.push({ base: true, angle, radius });
    } else {
      // Free-drifting instanced petals in dark sanctuary air
      const angle = ((i - 24) / 40) * Math.PI * 2;
      const radius = 1.65 + (i % 5) * 0.38;
      const y = 0.35 + ((i * 37) % 100) / 55;
      dummy.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      dummy.rotation.set(0.6 + i * 0.3, angle, 0.4);
      dummy.scale.setScalar(0.32 + (i % 3) * 0.09);
      orbitalMeta.push({ base: false, angle, radius, y, speed: 0.14 + (i % 4) * 0.04, phase: i * 0.7 });
    }
    dummy.updateMatrix();
    instancedPetals.setMatrixAt(i, dummy.matrix);
  }
  instancedPetals.instanceMatrix.needsUpdate = true;
  group.add(instancedPetals);

  // Instanced glowing golden stamen filaments around the flower center (96 instances)
  const stamenGeo = new THREE.CylinderGeometry(0.008, 0.014, 0.24, 6);
  stamenGeo.translate(0, 0.12, 0);
  const stamenMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#C98245"),
    emissive: new THREE.Color("#B55A2A"),
    emissiveIntensity: 1.45,
    roughness: 0.3,
    metalness: 0.2
  });

  const countStamen = 96;
  const instancedStamen = new THREE.InstancedMesh(stamenGeo, stamenMat, countStamen);
  for (let i = 0; i < countStamen; i++) {
    const phi = Math.acos(1 - (2 * (i + 0.5)) / (countStamen * 2.2));
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const r = 0.19;
    dummy.position.set(
      Math.sin(phi) * Math.cos(theta) * r,
      0.34 + Math.cos(phi) * 0.10,
      Math.sin(phi) * Math.sin(theta) * r
    );
    dummy.rotation.set(Math.sin(theta) * phi * 0.85, 0, -Math.cos(theta) * phi * 0.85);
    dummy.scale.setScalar(0.85 + (i % 3) * 0.14);
    dummy.updateMatrix();
    instancedStamen.setMatrixAt(i, dummy.matrix);
  }
  instancedStamen.instanceMatrix.needsUpdate = true;
  group.add(instancedStamen);

  return { group, instancedPetals, orbitalMeta, dummy };
}

/* ------------------------------------------------------------
   GPU Pollen & Sacred Incense Ember Particle System (THREE.Points)
   ------------------------------------------------------------ */
function buildParticleSystem() {
  const count = 260;
  const positions = new Float32Array(count * 3);
  const scales = new Float32Array(count);
  const phases = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 0.4 + Math.random() * 4.2;
    positions[i * 3] = Math.cos(angle) * dist;
    positions[i * 3 + 1] = Math.random() * 3.0;
    positions[i * 3 + 2] = Math.sin(angle) * dist - 0.3;
    scales[i] = 0.5 + Math.random() * 1.4;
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
      uColor: { value: new THREE.Color("#E29B63") }
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPixelRatio;
      attribute float aScale;
      attribute float aPhase;
      varying float vAlpha;

      void main() {
        vec3 p = position;
        float t = uTime * 0.28 + aPhase;
        p.y = mod(p.y + uTime * 0.14, 3.1) - 0.15;
        p.x += sin(t) * 0.16;
        p.z += cos(t * 0.85) * 0.16;

        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = aScale * 18.0 * uPixelRatio * (1.0 / max(1.0, -mvPosition.z));
        vAlpha = smoothstep(0.0, 0.45, p.y) * smoothstep(3.0, 2.0, p.y) * 0.72;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        float d = distance(gl_PointCoord, vec2(0.5));
        float glow = smoothstep(0.5, 0.05, d);
        gl_FragColor = vec4(uColor * (1.1 + glow * 0.5), glow * vAlpha);
      }
    `
  });

  return new THREE.Points(geo, mat);
}

/* ------------------------------------------------------------
   Main Scene Initialization
   ------------------------------------------------------------ */
async function initFlowerScene(canvasEl) {
  const prefersReduced =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const container = canvasEl.parentElement;
  const width = container.clientWidth || 1200;
  const height = container.clientHeight || 500;

  const renderer = new THREE.WebGLRenderer({
    canvas: canvasEl,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance"
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#0A120C");
  scene.fog = new THREE.FogExp2("#0B140E", 0.095);

  const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 40);
  camera.position.set(0, 1.55, 4.15);
  camera.lookAt(0, 0.45, 0);

  // Global Illumination via PMREM + RoomEnvironment IBL
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTexture;
  scene.environmentIntensity = 0.36;

  // Hemisphere indirect bounce + Shadow-casting directional key + rim light
  const hemiLight = new THREE.HemisphereLight("#4E634D", "#150D09", 0.85);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight("#F5C396", 2.35);
  keyLight.position.set(3.2, 4.8, 3.0);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 14;
  keyLight.shadow.camera.left = -2.6;
  keyLight.shadow.camera.right = 2.6;
  keyLight.shadow.camera.top = 2.6;
  keyLight.shadow.camera.bottom = -2.6;
  keyLight.shadow.bias = -0.0004;
  scene.add(keyLight);

  const rimLight = new THREE.SpotLight("#A84B31", 12, 12, Math.PI * 0.35, 0.7, 1.2);
  rimLight.position.set(-2.8, 2.2, -2.5);
  rimLight.lookAt(0, 0.4, 0);
  scene.add(rimLight);

  // Procedural Normal & Roughness maps
  const { normalMap, roughnessMap } = createPetalMaps();

  // Planar Mirror Reflector + Obsidian Basalt Water Pool (SSR foundation)
  const poolGeo = new THREE.CircleGeometry(6.5, 64);
  const mirrorPool = new Reflector(poolGeo, {
    clipBias: 0.003,
    textureWidth: Math.min(1024, width),
    textureHeight: Math.min(1024, height),
    color: 0x162218
  });
  mirrorPool.rotation.x = -Math.PI / 2;
  mirrorPool.position.y = -0.04;
  scene.add(mirrorPool);

  // Translucent dark stone shadow-receiving surface layered cleanly above reflector
  const stoneOverlayGeo = new THREE.CircleGeometry(6.5, 64);
  const stoneOverlayMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#0D160F"),
    roughness: 0.34,
    metalness: 0.15,
    normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    transparent: true,
    opacity: 0.62
  });
  const stoneOverlay = new THREE.Mesh(stoneOverlayGeo, stoneOverlayMat);
  stoneOverlay.rotation.x = -Math.PI / 2;
  stoneOverlay.position.y = -0.032;
  stoneOverlay.receiveShadow = true;
  scene.add(stoneOverlay);

  // Carved Dark Stone Pedestal Ring beneath the sacred flower
  const plinthGeo = new THREE.CylinderGeometry(0.68, 0.84, 0.16, 48);
  const plinthMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#131C14"),
    roughness: 0.72,
    metalness: 0.12,
    normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45)
  });
  const plinth = new THREE.Mesh(plinthGeo, plinthMat);
  plinth.position.y = 0.04;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  scene.add(plinth);

  // Volumetric Clouds Layer
  const cloudPlane = createVolumetricCloudsMesh();
  scene.add(cloudPlane);

  // Flower Assembly Group (GLB model + GPU Instanced Flora)
  const flowerRoot = new THREE.Group();
  flowerRoot.position.y = 0.16;
  scene.add(flowerRoot);

  // Load Blender-compatible binary GLB model
  const loader = new GLTFLoader();
  loader.load(
    "assets/3d/sacred-flower.glb",
    (gltf) => {
      const model = gltf.scene;
      const tierTints = ["#702718", "#501B11", "#2B110D"];
      let meshIdx = 0;

      model.traverse((child) => {
        if (!child.isMesh) return;
        child.castShadow = true;
        child.receiveShadow = true;

        if (child.name.includes("Thalamus") || child.name.includes("Core")) {
          child.material = new THREE.MeshStandardMaterial({
            color: new THREE.Color("#8B4D24"),
            emissive: new THREE.Color("#3D1B09"),
            emissiveIntensity: 0.6,
            roughness: 0.42,
            metalness: 0.25,
            normalMap,
            normalScale: new THREE.Vector2(0.6, 0.6)
          });
        } else {
          const hex = tierTints[Math.min(meshIdx, tierTints.length - 1)];
          meshIdx++;
          child.material = new THREE.MeshPhysicalMaterial({
            color: new THREE.Color(hex),
            roughness: 0.54,
            metalness: 0.04,
            clearcoat: 0.18,
            clearcoatRoughness: 0.42,
            sheen: 0.85,
            sheenRoughness: 0.65,
            sheenColor: new THREE.Color("#C96D4B"),
            normalMap,
            normalScale: new THREE.Vector2(0.95, 0.95),
            roughnessMap,
            side: THREE.DoubleSide
          });
        }
      });

      model.scale.setScalar(1.12);
      flowerRoot.add(model);
    },
    undefined,
    (error) => {
      console.warn("Could not load sacred-flower.glb:", error);
    }
  );

  // Add GPU Instanced calyx sepals, orbiting dark petals & glowing stamens
  const { group: instancedGroup, instancedPetals, orbitalMeta, dummy } =
    buildInstancedFlora(normalMap, roughnessMap);
  flowerRoot.add(instancedGroup);

  // Add GPU Pollen & Ember Particle System
  const particles = buildParticleSystem();
  scene.add(particles);

  // Post-Processing: Render -> Screen Space Reflection -> UnrealBloom -> Output
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const ssrPass = new ShaderPass(ScreenSpaceReflectionShader);
  composer.addPass(ssrPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    0.42, // subtle bloom strength
    0.58, // radius
    0.72  // high luminance threshold (only stamen glow & golden pollen bloom)
  );
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // Interactive Pointer & Drag Orbit State
  let targetRotY = 0.2;
  let targetRotX = 0.0;
  let dragOffset = 0;
  let isDragging = false;
  let lastClientX = 0;

  container.addEventListener("pointermove", (e) => {
    const rect = container.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    targetRotY = nx * 0.48;
    targetRotX = ny * 0.14;
    if (isDragging) {
      dragOffset += (e.clientX - lastClientX) * 0.008;
      lastClientX = e.clientX;
    }
  });

  canvasEl.addEventListener("pointerdown", (e) => {
    isDragging = true;
    lastClientX = e.clientX;
  });

  window.addEventListener("pointerup", () => {
    isDragging = false;
  });

  // Resize observer
  const handleResize = () => {
    const w = container.clientWidth || 1200;
    const h = container.clientHeight || 500;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloomPass.setSize(w, h);
  };
  window.addEventListener("resize", handleResize);

  // Pause rendering when scrolled offscreen for smooth CPU/GPU behavior
  let isInView = true;
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        isInView = entries[0].isIntersecting;
      },
      { threshold: 0.05 }
    );
    io.observe(container);
  }

  if (metaBadge) {
    metaBadge.title = "Interactive WebGL2 3D Flower — move cursor or drag to orbit";
  }

  const clock = new THREE.Clock();

  function renderFrame() {
    if (isInView) {
      const elapsed = clock.getElapsedTime();

      cloudPlane.material.uniforms.uTime.value = elapsed;
      particles.material.uniforms.uTime.value = elapsed;
      ssrPass.uniforms.uTime.value = elapsed;

      // Smooth breathing rotation on the Dark Sacred Flower
      flowerRoot.rotation.y += (elapsed * 0.16 + targetRotY + dragOffset - flowerRoot.rotation.y) * 0.045;
      flowerRoot.rotation.x += (targetRotX - flowerRoot.rotation.x) * 0.05;
      flowerRoot.position.y = 0.16 + Math.sin(elapsed * 1.1) * 0.025;

      // Update floating instanced petal positions gently
      for (let i = 24; i < orbitalMeta.length; i++) {
        const m = orbitalMeta[i];
        const a = m.angle + elapsed * m.speed;
        const y = m.y + Math.sin(elapsed * 1.2 + m.phase) * 0.11;
        dummy.position.set(Math.cos(a) * m.radius, y, Math.sin(a) * m.radius);
        dummy.rotation.set(0.7 + elapsed * 0.25 + m.phase, a, 0.45);
        dummy.scale.setScalar(0.32 + (i % 3) * 0.09);
        dummy.updateMatrix();
        instancedPetals.setMatrixAt(i, dummy.matrix);
      }
      instancedPetals.instanceMatrix.needsUpdate = true;

      composer.render();
    }

    if (!prefersReduced) {
      requestAnimationFrame(renderFrame);
    }
  }

  renderFrame();
}
