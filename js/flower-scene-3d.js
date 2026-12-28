/* ============================================================
   FlowerCycle — Clean Dedicated Dark 3D Sacred Flower Engine
   Renders smoothly inside #heroFlowerCanvas (no floating spheres
   over page text, no corner telemetry overlays):
   - Blender-compatible GLTF/GLB Asset (assets/3d/sacred-flower.glb)
   - PBR Materials + Procedural Tangent-Space Petal Normal Map
   - GPU Instancing (calyx sepals & golden stamens)
   - GLSL Volumetric Mist / Clouds + PCFSoftShadowMap
   - PMREM Global Illumination + Planar Reflector / SSR + Bloom
   - GPU Pollen Particle System (THREE.Points)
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

if (canvas) {
  initFlowerStage(canvas).catch((err) => {
    console.warn("3D Hero Stage fallback active:", err);
  });
}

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

const ScreenSpaceReflectionShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uIntensity: { value: 0.2 }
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
      float zone = smoothstep(0.36, 0.04, vUv.y);
      float ripple = sin(vUv.x * 58.0 + uTime * 1.1) * cos(vUv.y * 92.0 - uTime * 0.8) * 0.003 * zone;
      vec2 reflUv = vec2(clamp(vUv.x + ripple, 0.01, 0.99), clamp(0.70 - vUv.y + ripple * 0.5, 0.01, 0.98));
      vec3 refl = texture2D(tDiffuse, reflUv).rgb;
      float fresnel = pow(1.0 - clamp(vUv.y * 1.85, 0.0, 1.0), 2.0);
      gl_FragColor = vec4(base.rgb + refl * zone * fresnel * uIntensity, base.a);
    }
  `
};

function createVolumetricCloudsMesh() {
  const geo = new THREE.PlaneGeometry(16, 7.5, 1, 1);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color("#101D13") },
      uColorB: { value: new THREE.Color("#243322") },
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
        float v = 0.0, a = 0.5;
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
        float density = smoothstep(0.34, 0.86, n2);
        float edgeFade = smoothstep(0.0, 0.28, vUv.x) * smoothstep(1.0, 0.72, vUv.x)
                       * smoothstep(0.02, 0.35, vUv.y) * smoothstep(1.0, 0.58, vUv.y);
        float centerLight = exp(-length(vUv - vec2(0.5, 0.45)) * 2.8);
        vec3 col = mix(uColorA, uColorB, n1);
        col = mix(col, uWarmRim, centerLight * 0.46);
        gl_FragColor = vec4(col, density * edgeFade * 0.65);
      }
    `
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, 1.35, -3.6);
  return mesh;
}

function buildInstancedFlora(normalMap, roughnessMap) {
  const group = new THREE.Group();

  // Instanced sculpted dark sepal/calyx crown cleanly integrated on flower base (32 instances)
  const petalGeo = new THREE.ConeGeometry(0.16, 0.64, 7, 4, true);
  petalGeo.scale(1.15, 1.0, 0.28);
  petalGeo.translate(0, 0.32, 0);

  const calyxMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#203021"),
    roughness: 0.58,
    metalness: 0.05,
    sheen: 0.65,
    sheenColor: new THREE.Color("#8B432C"),
    normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap,
    side: THREE.DoubleSide
  });

  const countSepals = 32;
  const instancedSepals = new THREE.InstancedMesh(petalGeo, calyxMat, countSepals);
  instancedSepals.castShadow = true;
  instancedSepals.receiveShadow = true;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < countSepals; i++) {
    const angle = (i / countSepals) * Math.PI * 2;
    const radius = i % 2 === 0 ? 0.46 : 0.36;
    dummy.position.set(Math.cos(angle) * radius, 0.19, Math.sin(angle) * radius);
    dummy.rotation.set(i % 2 === 0 ? 1.24 : 1.05, -angle + Math.PI * 0.5, 0);
    dummy.scale.set(1.05, 1.22, 1.0);
    dummy.updateMatrix();
    instancedSepals.setMatrixAt(i, dummy.matrix);
  }
  instancedSepals.instanceMatrix.needsUpdate = true;
  group.add(instancedSepals);

  // Instanced glowing golden stamen filaments around center core (96 instances)
  const stamenGeo = new THREE.CylinderGeometry(0.008, 0.015, 0.25, 6);
  stamenGeo.translate(0, 0.125, 0);
  const stamenMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#D48848"),
    emissive: new THREE.Color("#B55A2A"),
    emissiveIntensity: 1.45,
    roughness: 0.3,
    metalness: 0.22
  });

  const countStamen = 96;
  const instancedStamen = new THREE.InstancedMesh(stamenGeo, stamenMat, countStamen);
  for (let i = 0; i < countStamen; i++) {
    const phi = Math.acos(1 - (2 * (i + 0.5)) / (countStamen * 2.2));
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const r = 0.20;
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

  return group;
}

function buildParticleSystem() {
  const count = 220;
  const positions = new Float32Array(count * 3);
  const scales = new Float32Array(count);
  const phases = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 0.35 + Math.random() * 3.8;
    positions[i * 3] = Math.cos(angle) * dist;
    positions[i * 3 + 1] = Math.random() * 2.8;
    positions[i * 3 + 2] = Math.sin(angle) * dist - 0.3;
    scales[i] = 0.45 + Math.random() * 1.25;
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
        p.y = mod(p.y + uTime * 0.14, 3.0) - 0.1;
        p.x += sin(t) * 0.14;
        p.z += cos(t * 0.85) * 0.14;

        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = aScale * 17.0 * uPixelRatio * (1.0 / max(1.0, -mvPosition.z));
        vAlpha = smoothstep(0.0, 0.45, p.y) * smoothstep(2.9, 1.8, p.y) * 0.72;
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

async function initFlowerStage(canvasEl) {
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
  renderer.toneMappingExposure = 0.94;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#09100B");
  scene.fog = new THREE.FogExp2("#0A120C", 0.095);

  const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 40);
  camera.position.set(0, 1.65, 3.85);
  camera.lookAt(0, 0.46, 0);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.34;

  const hemiLight = new THREE.HemisphereLight("#4E634D", "#150D09", 0.82);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight("#F5C396", 2.45);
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

  const rimLight = new THREE.SpotLight("#A84B31", 14, 12, Math.PI * 0.35, 0.7, 1.2);
  rimLight.position.set(-2.8, 2.2, -2.5);
  rimLight.lookAt(0, 0.4, 0);
  scene.add(rimLight);

  const { normalMap, roughnessMap } = createBotanicalMaps();

  const poolGeo = new THREE.CircleGeometry(6.5, 64);
  const mirrorPool = new Reflector(poolGeo, {
    clipBias: 0.003,
    textureWidth: Math.min(1024, width),
    textureHeight: Math.min(1024, height),
    color: 0x121d14
  });
  mirrorPool.rotation.x = -Math.PI / 2;
  mirrorPool.position.y = -0.04;
  scene.add(mirrorPool);

  const stoneOverlay = new THREE.Mesh(
    new THREE.CircleGeometry(6.5, 64),
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#0B130D"),
      roughness: 0.32,
      metalness: 0.16,
      normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      transparent: true,
      opacity: 0.64
    })
  );
  stoneOverlay.rotation.x = -Math.PI / 2;
  stoneOverlay.position.y = -0.032;
  stoneOverlay.receiveShadow = true;
  scene.add(stoneOverlay);

  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(0.7, 0.86, 0.16, 48),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color("#111A12"),
      roughness: 0.72,
      metalness: 0.12,
      normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45)
    })
  );
  plinth.position.y = 0.04;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  scene.add(plinth);

  const cloudPlane = createVolumetricCloudsMesh();
  scene.add(cloudPlane);

  const flowerRoot = new THREE.Group();
  flowerRoot.position.y = 0.18;
  scene.add(flowerRoot);

  const loader = new GLTFLoader();
  loader.load(
    "assets/3d/sacred-flower.glb",
    (gltf) => {
      const model = gltf.scene;
      const tierTints = ["#6B2316", "#4B180F", "#260F0B"];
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
          const hex = tierTints[Math.min(meshIdx++, tierTints.length - 1)];
          child.material = new THREE.MeshPhysicalMaterial({
            color: new THREE.Color(hex),
            roughness: 0.52,
            metalness: 0.04,
            clearcoat: 0.22,
            clearcoatRoughness: 0.38,
            sheen: 0.85,
            sheenRoughness: 0.62,
            sheenColor: new THREE.Color("#C96D4B"),
            normalMap,
            normalScale: new THREE.Vector2(0.95, 0.95),
            roughnessMap,
            side: THREE.DoubleSide
          });
        }
      });

      model.scale.setScalar(1.22);
      flowerRoot.add(model);
    },
    undefined,
    (error) => console.warn("Could not load sacred-flower.glb:", error)
  );

  flowerRoot.add(buildInstancedFlora(normalMap, roughnessMap));

  const particles = buildParticleSystem();
  scene.add(particles);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const ssrPass = new ShaderPass(ScreenSpaceReflectionShader);
  composer.addPass(ssrPass);

  const bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.4, 0.56, 0.72);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  let targetRotY = 0.2;
  let targetRotX = 0.0;
  let dragOffset = 0;
  let isDragging = false;
  let lastClientX = 0;

  container.addEventListener("pointermove", (e) => {
    const rect = container.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    targetRotY = nx * 0.52;
    targetRotX = ny * 0.16;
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

  window.addEventListener("resize", () => {
    const w = container.clientWidth || 1200;
    const h = container.clientHeight || 500;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloomPass.setSize(w, h);
  });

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

  const clock = new THREE.Clock();

  function renderFrame() {
    if (isInView) {
      const elapsed = clock.getElapsedTime();
      cloudPlane.material.uniforms.uTime.value = elapsed;
      particles.material.uniforms.uTime.value = elapsed;
      ssrPass.uniforms.uTime.value = elapsed;

      flowerRoot.rotation.y +=
        (elapsed * 0.18 + targetRotY + dragOffset - flowerRoot.rotation.y) * 0.05;
      flowerRoot.rotation.x += (targetRotX - flowerRoot.rotation.x) * 0.05;
      flowerRoot.position.y = 0.18 + Math.sin(elapsed * 1.1) * 0.025;

      composer.render();
    }
    if (!prefersReduced) {
      requestAnimationFrame(renderFrame);
    }
  }

  renderFrame();
}
