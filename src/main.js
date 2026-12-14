import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { evaluateRampPhysics, MODEL_PHYSICS_SPEC } from './physics.js';

const MM = 0.001;

// App State
const state = {
  modelId: 'P01',
  mode: 'assembly', // 'assembly' | 'physics'
  ssotMap: {},
  massMap: {},
  explodeFactor: 0,
  targetExplodeFactor: 0,
  showSkin: true,
  xray: false,
  showVectors: true,
  demoGait: false,
  selectedPartId: null,
  hoveredPartId: null,
  // Guided assembly & auto-assemble demo
  challengeActive: false,
  autoAssembleTimer: null,
  assemblyOrder: [],
  installedCount: 0,
  // Physics inquiry
  angleDeg: 7.5,
  mu: 0.35,
  dxMm: 0,
  dzMm: 0,
  simRunning: false,
  simTime: 0,
  simDistM: 0,
  simTipAngle: 0,
  simFallY: 0,
  logs: [],
};

// Three.js Globals
const container = document.getElementById('three-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1b2942);

const camera = new THREE.PerspectiveCamera(42, 1, 0.005, 10);
camera.position.set(0.24, 0.16, 0.24);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.22;
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.target.set(0, 0.04, 0);

// Upgraded Studio 3-Point Lighting (high contrast for both matte black bear & warm wood)
scene.add(new THREE.AmbientLight(0xffffff, 0.85));
scene.add(new THREE.HemisphereLight(0xf0f9ff, 0x475569, 0.78));

const dirLight = new THREE.DirectionalLight(0xfffbeb, 1.65);
dirLight.position.set(0.45, 0.85, 0.55);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(1024, 1024);
dirLight.shadow.camera.near = 0.05;
dirLight.shadow.camera.far = 2.5;
const d = 0.45;
dirLight.shadow.camera.left = -d;
dirLight.shadow.camera.right = d;
dirLight.shadow.camera.top = d;
dirLight.shadow.camera.bottom = -d;
scene.add(dirLight);

const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.75);
rimLight.position.set(-0.5, 0.45, -0.45);
scene.add(rimLight);

// Assembly Studio Floor Grid
const studioFloor = new THREE.Group();
const grid = new THREE.GridHelper(0.6, 24, 0x38bdf8, 0x334766);
grid.position.y = 0;
studioFloor.add(grid);
const shadowPlane = new THREE.Mesh(
  new THREE.PlaneGeometry(0.8, 0.8),
  new THREE.ShadowMaterial({ opacity: 0.24 })
);
shadowPlane.rotation.x = -Math.PI / 2;
shadowPlane.receiveShadow = true;
studioFloor.add(shadowPlane);
scene.add(studioFloor);

// Physics Ramp Assembly
const rampRoot = new THREE.Group();
rampRoot.visible = false;
scene.add(rampRoot);

const rampPivot = new THREE.Group();
rampRoot.add(rampPivot);

const RAMP_LEN = 0.58;
const RAMP_W = 0.24;
const RAMP_THICK = 0.014;

const rampBoard = new THREE.Mesh(
  new THREE.BoxGeometry(RAMP_LEN, RAMP_THICK, RAMP_W),
  new THREE.MeshStandardMaterial({ color: 0xb98a56, roughness: 0.65, metalness: 0.02 })
);
rampBoard.position.set(RAMP_LEN / 2 - 0.12, -RAMP_THICK / 2, 0);
rampBoard.receiveShadow = true;
rampPivot.add(rampBoard);

const tickMat = new THREE.MeshBasicMaterial({ color: 0x3b2313 });
for (let i = 0; i <= 26; i++) {
  const isMajor = i % 5 === 0;
  const tick = new THREE.Mesh(
    new THREE.BoxGeometry(isMajor ? 0.0022 : 0.001, 0.0005, isMajor ? 0.022 : 0.011),
    tickMat
  );
  tick.position.set(-0.10 + i * 0.02, 0.0003, RAMP_W / 2 - 0.014);
  rampPivot.add(tick);
}

const startLine = new THREE.Mesh(
  new THREE.BoxGeometry(0.003, 0.0006, RAMP_W - 0.02),
  new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
);
startLine.position.set(0, 0.0004, 0);
rampPivot.add(startLine);

const tableFloor = new THREE.Mesh(
  new THREE.BoxGeometry(1.0, 0.01, 0.6),
  new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 })
);
tableFloor.position.set(0.18, -0.13, 0);
tableFloor.receiveShadow = true;
rampRoot.add(tableFloor);

// Walker Container
const walkerRig = new THREE.Group();
scene.add(walkerRig);

// Always-On-Top Physics Indicators (Fix I-03: depthTest=false + renderOrder=999)
const indicatorGroup = new THREE.Group();
walkerRig.add(indicatorGroup);

function makeOverlayMaterial(mat) {
  mat.depthTest = false;
  mat.depthWrite = false;
  mat.transparent = true;
  return mat;
}

const comSphere = new THREE.Mesh(
  new THREE.SphereGeometry(0.006, 20, 16),
  makeOverlayMaterial(new THREE.MeshBasicMaterial({ color: 0xf59e0b, opacity: 0.95 }))
);
comSphere.renderOrder = 1000;
indicatorGroup.add(comSphere);

const plumbLineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
const plumbLine = new THREE.Line(
  plumbLineGeo,
  makeOverlayMaterial(new THREE.LineBasicMaterial({ color: 0xfde047, opacity: 0.95 }))
);
plumbLine.renderOrder = 999;
indicatorGroup.add(plumbLine);

const projDot = new THREE.Mesh(
  new THREE.SphereGeometry(0.004, 14, 12),
  makeOverlayMaterial(new THREE.MeshBasicMaterial({ color: 0x22c55e, opacity: 0.98 }))
);
projDot.renderOrder = 1000;
indicatorGroup.add(projDot);

const supportPad = new THREE.Mesh(
  new THREE.PlaneGeometry(0.04, 0.055),
  new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.34, side: THREE.DoubleSide })
);
supportPad.rotation.x = -Math.PI / 2;
supportPad.position.y = 0.0014;
indicatorGroup.add(supportPad);

function makeOverlayArrow(dir, color, len) {
  const arr = new THREE.ArrowHelper(dir, new THREE.Vector3(), len, color, 0.011, 0.0065);
  arr.line.material.depthTest = false;
  arr.line.material.depthWrite = false;
  arr.cone.material.depthTest = false;
  arr.cone.material.depthWrite = false;
  arr.line.renderOrder = 998;
  arr.cone.renderOrder = 998;
  return arr;
}

const arrowGravity = makeOverlayArrow(new THREE.Vector3(0, -1, 0), 0xef4444, 0.052);
const arrowNormal = makeOverlayArrow(new THREE.Vector3(0, 1, 0), 0x38bdf8, 0.046);
const arrowFriction = makeOverlayArrow(new THREE.Vector3(-1, 0, 0), 0x22c55e, 0.036);
indicatorGroup.add(arrowGravity, arrowNormal, arrowFriction);

// Loaded model structures
const loader = new GLTFLoader();
let currentModelRoot = null;
let partMeshes = new Map();
let skinMeshes = [];
let legJoints = [];

// Fix I-01: Exact Zero-Penetration Grounding Helper in rampPivot local space!
const _tmpBox = new THREE.Box3();
const _tmpPt = new THREE.Vector3();
function groundWalkerToRamp() {
  if (!currentModelRoot) return;
  walkerRig.updateMatrixWorld(true);
  rampPivot.updateMatrixWorld(true);
  const invRamp = new THREE.Matrix4().copy(rampPivot.matrixWorld).invert();

  let minY = Infinity;
  currentModelRoot.traverse((obj) => {
    if (!obj.isMesh || !obj.visible) return;
    const geom = obj.geometry;
    if (!geom.boundingBox) geom.computeBoundingBox();
    const b = geom.boundingBox;
    const m = new THREE.Matrix4().multiplyMatrices(invRamp, obj.matrixWorld);
    for (let ix = 0; ix < 2; ix++) {
      for (let iy = 0; iy < 2; iy++) {
        for (let iz = 0; iz < 2; iz++) {
          _tmpPt.set(
            ix ? b.max.x : b.min.x,
            iy ? b.max.y : b.min.y,
            iz ? b.max.z : b.min.z
          ).applyMatrix4(m);
          if (_tmpPt.y < minY) minY = _tmpPt.y;
        }
      }
    }
  });
  if (minY !== Infinity && minY < 0.0002) {
    walkerRig.position.y -= minY;
  }
}

function enhanceMaterial(mesh, partInfo, modelId) {
  const name = mesh.name;
  let mat;
  if (name.includes('White_V_Chest') || name.includes('Eye')) {
    mat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x334155, emissiveIntensity: 0.18, roughness: 0.4 });
  } else if (name.includes('Snout') || name.includes('EarInner')) {
    mat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.68 });
  } else if (modelId === 'P01' && (partInfo || name.includes('SKIN_P01'))) {
    // Rich charcoal black with subtle sheen so silhouette pops cleanly against studio backdrop
    mat = new THREE.MeshStandardMaterial({ color: 0x1e222b, roughness: 0.62, metalness: 0.12 });
  } else if (name.includes('Visor') || name.includes('Antenna_Tip')) {
    mat = new THREE.MeshStandardMaterial({ color: 0x06b6d4, emissive: 0x0891b2, emissiveIntensity: 0.55, roughness: 0.2 });
  } else if (name.includes('LED')) {
    mat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 0.5 });
  } else if (name.includes('Beak') || name.includes('Wing')) {
    mat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.55 });
  } else if (name.includes('Dino_Eye')) {
    mat = new THREE.MeshStandardMaterial({ color: 0x29180c, roughness: 0.8 });
  } else if (partInfo) {
    const m = partInfo.material;
    if (m === 'wood') {
      const tint = modelId === 'L01' ? 0xdda96e : modelId === 'W01' ? 0xcc9056 : 0xd6a574;
      mat = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.55, metalness: 0.02 });
    } else if (m === 'metal') {
      mat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.28, metalness: 0.85 });
    } else if (m === 'silicone_elastomer') {
      mat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.42 });
    } else {
      mat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.4 });
    }
  } else {
    const tint = modelId === 'L01' ? 0xdda96e : 0xcc9056;
    mat = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.55 });
  }
  mesh.material = mat;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mat;
}

function computeExplodeVector(partInfo, modelId) {
  const [sx, sy] = partInfo.center_mm;
  const v = new THREE.Vector3(0, 0, 0);
  if (modelId === 'P01') {
    if (Math.abs(sy) > 1) v.set(0, -0.012, -Math.sign(sy) * 0.024);
    else if (sx > 20) v.set(0.022, 0, 0);
    return v;
  }
  if (Math.abs(sy) > 1) v.z = -Math.sign(sy) * (0.020 + Math.abs(sy) * 0.00055);
  if (modelId === 'M01' && (partInfo.id === 'BB-M01-P004' || partInfo.id === 'BB-M01-P005')) v.y = -0.026;
  if (modelId === 'M01' && partInfo.id === 'BB-M01-P015') v.x = 0.034;
  if (modelId === 'L01' && (partInfo.id === 'BB-L01-P003' || partInfo.id === 'BB-L01-P004')) v.y = 0.030;
  if (partInfo.shape === 'cylinder_y' && (!partInfo.holes || partInfo.holes.length === 0)) v.y = 0.034;
  return v;
}

async function loadData() {
  const [ssot, mass] = await Promise.all([
    fetch('./data/SSOT_candidate.json').then((r) => r.json()),
    fetch('./data/candidate_mass_com.json').then((r) => r.json()),
  ]);
  ssot.forEach((m) => (state.ssotMap[m.id] = m));
  mass.forEach((m) => (state.massMap[m.id] = m));
}

function stopAutoAssemble() {
  if (state.autoAssembleTimer) {
    clearInterval(state.autoAssembleTimer);
    state.autoAssembleTimer = null;
  }
}

async function loadModel(modelId) {
  stopAutoAssemble();
  state.modelId = modelId;
  state.selectedPartId = null;
  state.hoveredPartId = null;
  state.challengeActive = false;
  state.explodeFactor = 0;
  state.targetExplodeFactor = 0;
  document.getElementById('slider-explode').value = '0';
  document.getElementById('val-explode').textContent = '0%';
  document.getElementById('part-inspector').classList.add('hidden');
  document.getElementById('assembly-banner').classList.add('hidden');

  if (currentModelRoot) {
    walkerRig.remove(currentModelRoot);
    currentModelRoot = null;
  }
  partMeshes.clear();
  skinMeshes = [];
  legJoints = [];

  const ssot = state.ssotMap[modelId];
  const pInfoMap = Object.fromEntries(ssot.parts.map((p) => [p.id, p]));

  const gltf = await loader.loadAsync(`./models/${modelId}_neon_candidate.glb`);
  currentModelRoot = gltf.scene;
  walkerRig.add(currentModelRoot);

  currentModelRoot.traverse((obj) => {
    if (!obj.isMesh) return;
    const baseName = obj.name;
    const info = pInfoMap[baseName];
    const origMat = enhanceMaterial(obj, info, modelId);

    if (info) {
      partMeshes.set(baseName, {
        mesh: obj,
        basePos: obj.position.clone(),
        targetPos: obj.position.clone(),
        baseRot: obj.rotation.clone(),
        explodeVec: computeExplodeVector(info, modelId),
        info,
        origMat,
        visible: true,
        installed: true,
      });
    } else if (baseName.startsWith('SKIN_')) {
      skinMeshes.push({ mesh: obj, origMat });
    }
  });

  const legIds = new Set(ssot.joints.map((j) => j.child));
  if (modelId === 'M01') {
    legIds.add('BB-M01-P004');
    legIds.add('BB-M01-P005');
  }
  legIds.forEach((pid) => {
    const rec = partMeshes.get(pid);
    if (rec) {
      legJoints.push({ rec, side: rec.info.center_mm[1] < 0 ? -1 : 1 });
    }
  });

  state.assemblyOrder = ssot.parts.map((p) => p.id);
  state.installedCount = state.assemblyOrder.length;

  document.getElementById('hud-model-title').textContent = `${modelId} ${ssot.name}（${ssot.parts.length} 件獨立零件）`;
  document.getElementById('asm-progress-fill').style.width = '100%';
  document.getElementById('asm-progress-text').textContent = '已組裝完成';
  renderPartsList();
  applyVisualModes();
  resetSimulation();
  setCameraPreset(state.mode === 'physics' ? 'physics' : 'iso');
}

function applyVisualModes() {
  const showSkinNow = state.showSkin && !state.xray && !state.challengeActive && state.targetExplodeFactor < 0.05;
  skinMeshes.forEach(({ mesh }) => (mesh.visible = showSkinNow));

  partMeshes.forEach((rec, pid) => {
    let hideForSkin = false;
    if (showSkinNow) {
      if (state.modelId === 'L01' && (pid === 'BB-L01-P001' || pid === 'BB-L01-P002')) hideForSkin = true;
      if (state.modelId === 'W01' && pid === 'BB-W01-P001') hideForSkin = true;
    }
    rec.mesh.visible = rec.visible && !hideForSkin;

    if (state.xray) {
      rec.mesh.material.transparent = true;
      rec.mesh.material.opacity = pid === state.selectedPartId ? 0.92 : 0.34;
      rec.mesh.material.depthWrite = pid === state.selectedPartId;
    } else {
      rec.mesh.material.transparent = false;
      rec.mesh.material.opacity = 1.0;
      rec.mesh.material.depthWrite = true;
    }

    const isNextChallenge = state.challengeActive && state.assemblyOrder[state.installedCount] === pid;
    if (pid === state.selectedPartId) {
      rec.mesh.material.emissive?.setHex(0x0284c7);
      rec.mesh.material.emissiveIntensity = 0.5;
    } else if (isNextChallenge) {
      rec.mesh.material.emissive?.setHex(0x14b8a6);
      rec.mesh.material.emissiveIntensity = 0.6;
    } else if (pid === state.hoveredPartId && state.mode === 'assembly') {
      rec.mesh.material.emissive?.setHex(0x38bdf8);
      rec.mesh.material.emissiveIntensity = 0.25;
    } else if (!rec.mesh.name.includes('Visor') && !rec.mesh.name.includes('LED')) {
      rec.mesh.material.emissive?.setHex(0x000000);
      rec.mesh.material.emissiveIntensity = 0;
    }
  });

  const showInd = state.showVectors && state.mode === 'physics';
  indicatorGroup.visible = showInd;
  document.getElementById('vector-legend').classList.toggle('hidden', !showInd);
}

function updateTargetPositions() {
  partMeshes.forEach((rec) => {
    if (state.challengeActive) {
      const f = rec.installed ? 0 : 1.35;
      rec.targetPos.copy(rec.basePos).addScaledVector(rec.explodeVec, f);
      if (!rec.installed) rec.targetPos.y += 0.015;
    } else {
      rec.targetPos.copy(rec.basePos).addScaledVector(rec.explodeVec, state.targetExplodeFactor);
    }
  });
}

function renderPartsList() {
  const listEl = document.getElementById('parts-list');
  listEl.innerHTML = '';
  const ssot = state.ssotMap[state.modelId];
  ssot.parts.forEach((p) => {
    const rec = partMeshes.get(p.id);
    const row = document.createElement('div');
    row.className = 'part-item' + (state.selectedPartId === p.id ? ' selected' : '') + (rec && !rec.visible ? ' dimmed' : '');
    row.innerHTML = `
      <div class="part-item-left">
        <code>${p.id.replace('BB-', '')}</code>
        <span class="part-item-name">${p.name}</span>
      </div>
      <button class="eye-btn" title="切換顯示">${rec && rec.visible ? '👁️' : '🚫'}</button>
    `;
    row.addEventListener('click', (e) => {
      if (e.target.classList.contains('eye-btn')) {
        rec.visible = !rec.visible;
        renderPartsList();
        applyVisualModes();
        return;
      }
      selectPart(p.id);
    });
    listEl.appendChild(row);
  });
}

function selectPart(pid) {
  state.selectedPartId = pid;
  const rec = partMeshes.get(pid);
  if (!rec) return;

  if (state.challengeActive && state.assemblyOrder[state.installedCount] === pid) {
    installNextPart();
    return;
  }

  const p = rec.info;
  document.getElementById('insp-id').textContent = p.id;
  document.getElementById('insp-name').textContent = p.name;
  document.getElementById('insp-meta').textContent = `尺寸：${p.size_mm.join(' × ')} mm｜材質：${p.material}`;
  document.getElementById('insp-note').textContent = p.notes || '';
  document.getElementById('insp-toggle-vis').textContent = rec.visible ? '隱藏此零件' : '顯示此零件';
  document.getElementById('part-inspector').classList.remove('hidden');
  renderPartsList();
  applyVisualModes();
}

function startAssemblyChallenge(autoPlay = false) {
  stopAutoAssemble();
  state.challengeActive = true;
  state.installedCount = 0;
  state.targetExplodeFactor = 0;
  document.getElementById('slider-explode').value = '0';
  document.getElementById('val-explode').textContent = '0%';
  partMeshes.forEach((rec) => {
    rec.installed = false;
    rec.visible = true;
  });
  updateChallengeUI();
  updateTargetPositions();
  applyVisualModes();

  if (autoPlay) {
    state.autoAssembleTimer = setInterval(() => {
      if (!state.challengeActive) {
        stopAutoAssemble();
        return;
      }
      installNextPart();
    }, 520);
  }
}

function installNextPart() {
  if (!state.challengeActive) return;
  const pid = state.assemblyOrder[state.installedCount];
  const rec = partMeshes.get(pid);
  if (rec) {
    rec.installed = true;
    state.installedCount++;
  }
  updateChallengeUI();
  updateTargetPositions();
  applyVisualModes();
}

function updateChallengeUI() {
  const total = state.assemblyOrder.length;
  const pct = Math.round((state.installedCount / total) * 100);
  document.getElementById('asm-progress-fill').style.width = `${pct}%`;
  const banner = document.getElementById('assembly-banner');

  if (state.installedCount >= total) {
    stopAutoAssemble();
    state.challengeActive = false;
    document.getElementById('asm-progress-text').textContent = `完成 (${total}/${total})`;
    banner.classList.add('hidden');
    applyVisualModes();
  } else {
    const nextId = state.assemblyOrder[state.installedCount];
    const nextInfo = partMeshes.get(nextId)?.info;
    document.getElementById('asm-progress-text').textContent = `${state.installedCount} / ${total}`;
    document.getElementById('assembly-prompt').textContent =
      `步驟 ${state.installedCount + 1}/${total}：${nextId}（${nextInfo?.name || ''}）`;
    banner.classList.remove('hidden');
  }
}

function setMode(mode) {
  stopAutoAssemble();
  state.mode = mode;
  document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  document.getElementById('pane-assembly').classList.toggle('active', mode === 'assembly');
  document.getElementById('pane-physics').classList.toggle('active', mode === 'physics');

  const isPhys = mode === 'physics';
  studioFloor.visible = !isPhys;
  rampRoot.visible = isPhys;
  document.getElementById('hud-physics-badge').classList.toggle('hidden', !isPhys);
  document.getElementById('hover-tooltip').classList.add('hidden');

  if (isPhys) {
    state.challengeActive = false;
    state.targetExplodeFactor = 0;
    state.demoGait = false;
    document.getElementById('assembly-banner').classList.add('hidden');
    document.getElementById('part-inspector').classList.add('hidden');
    partMeshes.forEach((rec) => {
      rec.installed = true;
      rec.visible = true;
      rec.mesh.position.copy(rec.basePos);
      rec.targetPos.copy(rec.basePos);
    });
    resetSimulation();
    setCameraPreset('physics');
  } else {
    state.simRunning = false;
    walkerRig.position.set(0, 0, 0);
    walkerRig.rotation.set(0, 0, 0);
    if (walkerRig.parent !== scene) scene.add(walkerRig);
    setCameraPreset('iso');
  }
  applyVisualModes();
}

function updatePhysicsVisuals() {
  const res = evaluateRampPhysics(state.modelId, state.angleDeg, state.mu, state.dxMm, state.dzMm);
  const theta = (state.angleDeg * Math.PI) / 180;

  rampPivot.rotation.z = -theta;

  const [cx, , cz] = res.comMm;
  const comVec = new THREE.Vector3(cx * MM, cz * MM, 0);
  comSphere.position.copy(comVec);

  const projVec = new THREE.Vector3(res.projX * MM, 0.0018, 0);
  projDot.position.copy(projVec);
  projDot.material.color.setHex(res.insideSupport ? 0x22c55e : 0xef4444);

  plumbLineGeo.setFromPoints([comVec, projVec]);

  const spec = MODEL_PHYSICS_SPEC[state.modelId];
  const supW = (spec.supportFrontMm - spec.supportRearMm) * MM;
  const supMid = ((spec.supportFrontMm + spec.supportRearMm) / 2) * MM;
  supportPad.scale.set(supW / 0.04, 1, 1);
  supportPad.position.set(supMid, 0.0014, 0);
  supportPad.material.color.setHex(res.insideSupport ? 0x22c55e : 0xef4444);

  arrowGravity.position.copy(comVec);
  arrowGravity.setDirection(new THREE.Vector3(Math.sin(theta), -Math.cos(theta), 0).normalize());

  arrowNormal.position.set(res.projX * MM, 0.002, 0);
  arrowNormal.setDirection(new THREE.Vector3(0, 1, 0));

  arrowFriction.position.set(res.projX * MM, 0.003, 0);
  arrowFriction.setDirection(new THREE.Vector3(-1, 0, 0));
  arrowFriction.setLength(Math.max(0.014, Math.min(0.058, state.mu * 0.08)));

  // Fix I-02: Preserve hidden class whenever not in physics mode!
  const badge = document.getElementById('hud-physics-badge');
  badge.textContent = res.meta.zh;
  badge.className = `hud-status ${res.meta.css}` + (state.mode !== 'physics' ? ' hidden' : '');

  document.getElementById('tel-state').textContent = res.meta.zh;
  document.getElementById('tel-state').style.color = res.meta.color;
  document.getElementById('tel-proj').textContent = res.insideSupport
    ? `穩定區內 (${res.projX.toFixed(1)} mm)`
    : `超出支撐 (${res.projX.toFixed(1)} mm)`;
  document.getElementById('tel-proj').style.color = res.insideSupport ? '#86efac' : '#fca5a5';
  document.getElementById('tel-diagnosis').textContent = res.diagnosis;

  drawPhaseDiagram();
  return res;
}

function resetSimulation() {
  state.simRunning = false;
  state.simTime = 0;
  state.simDistM = 0;
  state.simTipAngle = 0;
  state.simFallY = 0;

  if (state.mode === 'physics') {
    rampPivot.add(walkerRig);
    walkerRig.position.set(0, 0, 0);
    walkerRig.rotation.set(0, 0, 0);
  }
  legJoints.forEach(({ rec }) => rec.mesh.rotation.copy(rec.baseRot));

  document.getElementById('btn-sim-play').textContent = '▶ 開始釋放';
  document.getElementById('tel-dist').textContent = '0.0 cm';
  document.getElementById('tel-speed').textContent = '0.0 cm/s';
  updatePhysicsVisuals();
}

function recordExperiment() {
  const res = evaluateRampPhysics(state.modelId, state.angleDeg, state.mu, state.dxMm, state.dzMm);
  state.logs.unshift({
    idx: state.logs.length + 1,
    model: state.modelId,
    angle: state.angleDeg,
    mu: state.mu,
    dx: state.dxMm,
    dz: state.dzMm,
    regime: res.regime,
    label: res.meta.short,
    color: res.meta.color,
    speed: res.speedCmPerSec.toFixed(1),
  });
  const tbody = document.getElementById('log-tbody');
  tbody.innerHTML = state.logs
    .map(
      (r) => `<tr>
      <td>${r.idx}</td><td>${r.model}</td><td>${r.angle}°</td><td>${r.mu.toFixed(2)}</td>
      <td>${r.dx}/${r.dz}</td><td style="color:${r.color};font-weight:700">${r.label}</td>
    </tr>`
    )
    .join('');
  drawPhaseDiagram();
}

function drawPhaseDiagram() {
  const canvas = document.getElementById('phase-canvas');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const padL = 32, padB = 20, padT = 8, padR = 10;
  const pw = W - padL - padR;
  const ph = H - padT - padB;

  const cols = 36, rows = 20;
  for (let i = 0; i < cols; i++) {
    const a = (i / (cols - 1)) * 25;
    for (let j = 0; j < rows; j++) {
      const m = 0.05 + (j / (rows - 1)) * 0.70;
      const r = evaluateRampPhysics(state.modelId, a, m, state.dxMm, state.dzMm);
      ctx.fillStyle = r.meta.color + '38';
      const x = padL + (i / cols) * pw;
      const y = padT + (1 - (j + 1) / rows) * ph;
      ctx.fillRect(x, y, pw / cols + 0.6, ph / rows + 0.6);
    }
  }

  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, padT);
  ctx.lineTo(padL, H - padB);
  ctx.lineTo(W - padR, H - padB);
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '10px sans-serif';
  ctx.fillText('0°', padL - 2, H - 6);
  ctx.fillText('12°', padL + pw * 0.48 - 8, H - 6);
  ctx.fillText('25° (θ)', W - 38, H - 6);
  ctx.fillText('0.75', 3, padT + 10);
  ctx.fillText('0.05', 3, H - padB);

  state.logs.forEach((r) => {
    if (r.model !== state.modelId) return;
    const x = padL + (r.angle / 25) * pw;
    const y = padT + (1 - (r.mu - 0.05) / 0.70) * ph;
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle = r.color;
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1;
    ctx.stroke();
  });

  const cx = padL + (state.angleDeg / 25) * pw;
  const cy = padT + (1 - (state.mu - 0.05) / 0.70) * ph;
  ctx.beginPath();
  ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function setCameraPreset(preset) {
  if (preset === 'iso') {
    camera.position.set(0.22, 0.14, 0.22);
    controls.target.set(0, 0.04, 0);
  } else if (preset === 'front') {
    camera.position.set(0.28, 0.05, 0);
    controls.target.set(0, 0.04, 0);
  } else if (preset === 'side') {
    camera.position.set(0, 0.05, 0.28);
    controls.target.set(0, 0.04, 0);
  } else if (preset === 'top') {
    camera.position.set(0.001, 0.30, 0.001);
    controls.target.set(0, 0.03, 0);
  } else if (preset === 'physics') {
    camera.position.set(0.20, 0.19, 0.42);
    controls.target.set(0.14, 0.02, 0);
  }
  controls.update();
}

// Raycasting: Hover Tooltip + Click Selection
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const tooltip = document.getElementById('hover-tooltip');
let downPos = { x: 0, y: 0 };

renderer.domElement.addEventListener('pointermove', (e) => {
  if (state.mode !== 'assembly') {
    tooltip.classList.add('hidden');
    return;
  }
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const targets = Array.from(partMeshes.values()).filter((r) => r.mesh.visible).map((r) => r.mesh);
  const hits = raycaster.intersectObjects(targets, false);
  if (hits.length > 0) {
    const pid = hits[0].object.name;
    const info = partMeshes.get(pid)?.info;
    if (state.hoveredPartId !== pid) {
      state.hoveredPartId = pid;
      applyVisualModes();
    }
    renderer.domElement.style.cursor = 'pointer';
    tooltip.textContent = `${pid} ${info?.name || ''}`;
    tooltip.style.left = `${e.clientX - rect.left}px`;
    tooltip.style.top = `${e.clientY - rect.top}px`;
    tooltip.classList.remove('hidden');
  } else {
    if (state.hoveredPartId) {
      state.hoveredPartId = null;
      applyVisualModes();
    }
    renderer.domElement.style.cursor = 'grab';
    tooltip.classList.add('hidden');
  }
});

renderer.domElement.addEventListener('pointerdown', (e) => {
  downPos = { x: e.clientX, y: e.clientY };
});
renderer.domElement.addEventListener('pointerup', (e) => {
  if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5) return;
  if (state.mode !== 'assembly') return;
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const targets = Array.from(partMeshes.values()).filter((r) => r.mesh.visible).map((r) => r.mesh);
  const hits = raycaster.intersectObjects(targets, false);
  if (hits.length > 0) selectPart(hits[0].object.name);
});

// Animation Loop
let lastTime = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  // Smooth Lerp for Explode / Guided Assembly positions
  if (state.mode === 'assembly') {
    const alpha = Math.min(1, dt * 11);
    partMeshes.forEach((rec) => {
      rec.mesh.position.lerp(rec.targetPos, alpha);
    });
    if (state.demoGait && state.targetExplodeFactor < 0.05 && !state.challengeActive) {
      const t = now * 0.004;
      legJoints.forEach(({ rec, side }) => (rec.mesh.rotation.z = Math.sin(t) * 0.25 * side));
    } else {
      legJoints.forEach(({ rec }) => (rec.mesh.rotation.z = rec.baseRot.z));
    }
  }

  // Physics Inquiry Simulation Step (Fix I-01: exact zero-penetration grounding!)
  if (state.mode === 'physics' && state.simRunning) {
    const res = evaluateRampPhysics(state.modelId, state.angleDeg, state.mu, state.dxMm, state.dzMm);
    state.simTime += dt;

    if (res.regime === 'STATIC_STICK') {
      const damp = Math.exp(-state.simTime * 5);
      walkerRig.rotation.x = Math.sin(state.simTime * 10) * 0.025 * damp;
      document.getElementById('tel-speed').textContent = '0.0 cm/s';
    } else if (res.regime === 'STABLE_WALK') {
      const omega = 2 * Math.PI * res.stepFreqHz;
      const vMs = res.speedCmPerSec / 100;
      state.simDistM += vMs * dt * (0.75 + 0.35 * Math.abs(Math.sin(omega * state.simTime)));
      walkerRig.position.set(state.simDistM, 0, 0);
      walkerRig.rotation.set(
        Math.sin(omega * state.simTime) * 0.085,
        0,
        Math.cos(omega * 2 * state.simTime) * 0.025
      );
      legJoints.forEach(({ rec, side }) => {
        rec.mesh.rotation.z = Math.sin(omega * state.simTime) * 0.22 * side;
      });
      groundWalkerToRamp();
      document.getElementById('tel-dist').textContent = `${(state.simDistM * 100).toFixed(1)} cm`;
      document.getElementById('tel-speed').textContent = `${res.speedCmPerSec.toFixed(1)} cm/s`;

      if (state.simDistM > 0.42) {
        state.simRunning = false;
        document.getElementById('btn-sim-play').textContent = '▶ 重新釋放';
      }
    } else if (res.regime === 'SLIP_FALL') {
      const vMs = Math.min(0.85, (res.speedCmPerSec / 100) * (0.5 + state.simTime * 1.4));
      state.simDistM += vMs * dt;
      walkerRig.position.x = state.simDistM;
      walkerRig.rotation.y = Math.min(0.85, state.simTime * 1.3);
      if (state.simDistM <= 0.44) {
        walkerRig.position.y = 0;
        walkerRig.rotation.z = -Math.min(0.32, state.simTime * 0.45);
        groundWalkerToRamp();
      } else {
        // Off the end of the ramp -> free fall!
        state.simFallY -= 9.81 * dt;
        walkerRig.position.y += state.simFallY * dt * 0.25;
        walkerRig.rotation.z -= dt * 3.8;
      }
      document.getElementById('tel-dist').textContent = `${(state.simDistM * 100).toFixed(1)} cm`;
      document.getElementById('tel-speed').textContent = `${(vMs * 100).toFixed(1)} cm/s`;
      if (state.simDistM > 0.56) {
        state.simRunning = false;
        document.getElementById('btn-sim-play').textContent = '▶ 重新釋放';
      }
    } else if (res.regime === 'FORWARD_TIP') {
      // Rotate smoothly up to 88 deg nose-down and clamp Box3.min.y === 0 (ZERO ramp penetration!)
      const maxTip = Math.PI * 0.48;
      state.simTipAngle = Math.min(maxTip, state.simTipAngle + dt * (2.0 + state.simTime * 3.2));
      state.simDistM += dt * 0.08 * Math.sin(state.simTipAngle);
      walkerRig.position.set(state.simDistM, 0, 0);
      walkerRig.rotation.set(0, 0, -state.simTipAngle);
      groundWalkerToRamp();
      document.getElementById('tel-dist').textContent = `${(state.simDistM * 100).toFixed(1)} cm`;
      document.getElementById('tel-speed').textContent = state.simTipAngle >= maxTip ? '已翻倒停止' : '前傾翻倒中';
      if (state.simTipAngle >= maxTip) {
        state.simRunning = false;
        document.getElementById('btn-sim-play').textContent = '▶ 重新釋放';
      }
    } else if (res.regime === 'BACKWARD_TIP') {
      const maxTip = Math.PI * 0.48;
      state.simTipAngle = Math.min(maxTip, state.simTipAngle + dt * (1.9 + state.simTime * 3.0));
      walkerRig.position.set(-Math.sin(state.simTipAngle) * 0.022, 0, 0);
      walkerRig.rotation.set(0, 0, state.simTipAngle);
      groundWalkerToRamp();
      document.getElementById('tel-dist').textContent = `${(-Math.sin(state.simTipAngle) * 2.2).toFixed(1)} cm`;
      document.getElementById('tel-speed').textContent = state.simTipAngle >= maxTip ? '已仰倒停止' : '後傾仰倒中';
      if (state.simTipAngle >= maxTip) {
        state.simRunning = false;
        document.getElementById('btn-sim-play').textContent = '▶ 重新釋放';
      }
    }
  }

  controls.update();
  renderer.render(scene, camera);
}

function handleResize() {
  const w = container.clientWidth;
  const h = container.clientHeight;
  if (w === 0 || h === 0) return;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}
window.addEventListener('resize', handleResize);

function bindUI() {
  document.querySelectorAll('.model-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.model-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      loadModel(btn.dataset.model);
    });
  });

  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => setMode(btn.dataset.mode));
  });

  document.querySelectorAll('[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => setCameraPreset(btn.dataset.cam));
  });

  document.getElementById('btn-toggle-skin').addEventListener('click', (e) => {
    state.showSkin = !state.showSkin;
    e.target.classList.toggle('active', state.showSkin);
    applyVisualModes();
  });

  document.getElementById('btn-toggle-xray').addEventListener('click', (e) => {
    state.xray = !state.xray;
    e.target.classList.toggle('active', state.xray);
    applyVisualModes();
  });

  document.getElementById('btn-toggle-vectors').addEventListener('click', (e) => {
    state.showVectors = !state.showVectors;
    e.target.classList.toggle('active', state.showVectors);
    applyVisualModes();
  });

  const sliderExp = document.getElementById('slider-explode');
  sliderExp.addEventListener('input', () => {
    stopAutoAssemble();
    state.challengeActive = false;
    document.getElementById('assembly-banner').classList.add('hidden');
    state.targetExplodeFactor = Number(sliderExp.value) / 100;
    document.getElementById('val-explode').textContent = `${sliderExp.value}%`;
    updateTargetPositions();
    applyVisualModes();
  });

  document.querySelectorAll('[data-exp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sliderExp.value = btn.dataset.exp;
      sliderExp.dispatchEvent(new Event('input'));
    });
  });

  document.getElementById('btn-demo-gait').addEventListener('click', (e) => {
    state.demoGait = !state.demoGait;
    e.target.classList.toggle('active', state.demoGait);
  });

  document.getElementById('btn-start-challenge').addEventListener('click', () => startAssemblyChallenge(false));
  document.getElementById('btn-auto-assemble').addEventListener('click', () => startAssemblyChallenge(true));
  document.getElementById('btn-install-next').addEventListener('click', installNextPart);
  document.getElementById('btn-go-physics').addEventListener('click', () => setMode('physics'));
  document.getElementById('btn-show-all-parts').addEventListener('click', () => {
    partMeshes.forEach((r) => (r.visible = true));
    renderPartsList();
    applyVisualModes();
  });
  document.getElementById('insp-close').addEventListener('click', () => {
    state.selectedPartId = null;
    document.getElementById('part-inspector').classList.add('hidden');
    renderPartsList();
    applyVisualModes();
  });
  document.getElementById('insp-toggle-vis').addEventListener('click', () => {
    const rec = partMeshes.get(state.selectedPartId);
    if (!rec) return;
    rec.visible = !rec.visible;
    document.getElementById('insp-toggle-vis').textContent = rec.visible ? '隱藏此零件' : '顯示此零件';
    renderPartsList();
    applyVisualModes();
  });

  const sAngle = document.getElementById('slider-angle');
  const sMu = document.getElementById('slider-mu');
  const sDx = document.getElementById('slider-com-x');
  const sDz = document.getElementById('slider-com-z');

  const syncSliders = () => {
    state.angleDeg = Number(sAngle.value);
    state.mu = Number(sMu.value);
    state.dxMm = Number(sDx.value);
    state.dzMm = Number(sDz.value);
    document.getElementById('val-angle').textContent = `${state.angleDeg.toFixed(1)}°`;
    document.getElementById('val-mu').textContent = state.mu.toFixed(2);
    document.getElementById('val-com-x').textContent = `${state.dxMm > 0 ? '+' : ''}${state.dxMm} mm`;
    document.getElementById('val-com-z').textContent = `${state.dzMm > 0 ? '+' : ''}${state.dzMm} mm`;
    resetSimulation();
  };
  [sAngle, sMu, sDx, sDz].forEach((el) => el.addEventListener('input', syncSliders));

  document.querySelectorAll('[data-mu]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sMu.value = btn.dataset.mu;
      syncSliders();
    });
  });

  // Interactive Click-to-Test on Phase Diagram Canvas!
  const phaseCanvas = document.getElementById('phase-canvas');
  phaseCanvas.addEventListener('click', (e) => {
    const rect = phaseCanvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * phaseCanvas.width;
    const py = ((e.clientY - rect.top) / rect.height) * phaseCanvas.height;
    const padL = 32, padB = 20, padT = 8, padR = 10;
    const pw = phaseCanvas.width - padL - padR;
    const ph = phaseCanvas.height - padT - padB;
    const normX = Math.max(0, Math.min(1, (px - padL) / pw));
    const normY = Math.max(0, Math.min(1, 1 - (py - padT) / ph));
    sAngle.value = (Math.round(normX * 25 * 2) / 2).toFixed(1);
    sMu.value = (0.05 + normY * 0.70).toFixed(2);
    syncSliders();
    state.simRunning = true;
    document.getElementById('btn-sim-play').textContent = '⏸ 暫停';
  });

  const PRESETS = {
    walk: { angle: 7.5, mu: 0.34, dx: 0, dz: 0 },
    stick: { angle: 1.5, mu: 0.52, dx: 0, dz: 0 },
    slip: { angle: 10.0, mu: 0.08, dx: 0, dz: 0 },
    forward: { angle: 18.0, mu: 0.45, dx: 14, dz: 18 },
    backward: { angle: 3.0, mu: 0.35, dx: -24, dz: 6 },
  };
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = PRESETS[btn.dataset.preset];
      sAngle.value = p.angle;
      sMu.value = p.mu;
      sDx.value = p.dx;
      sDz.value = p.dz;
      syncSliders();
      state.simRunning = true;
      document.getElementById('btn-sim-play').textContent = '⏸ 暫停';
    });
  });

  document.getElementById('btn-sim-play').addEventListener('click', () => {
    if (!state.simRunning && (state.simDistM > 0.35 || state.simTipAngle > 0.5)) resetSimulation();
    state.simRunning = !state.simRunning;
    document.getElementById('btn-sim-play').textContent = state.simRunning ? '⏸ 暫停' : '▶ 繼續釋放';
  });
  document.getElementById('btn-sim-reset').addEventListener('click', resetSimulation);
  document.getElementById('btn-sim-record').addEventListener('click', recordExperiment);

  document.getElementById('btn-export-csv').addEventListener('click', () => {
    if (!state.logs.length) return;
    const header = '編號,模型,斜坡角度_deg,摩擦係數_mu,重心前後偏移_mm,重心高度偏移_mm,物理反應,估算速率_cm_s\n';
    const body = state.logs
      .map((r) => `${r.idx},${r.model},${r.angle},${r.mu},${r.dx},${r.dz},${r.label},${r.speed}`)
      .join('\n');
    const blob = new Blob(['\uFEFF' + header + body], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `blackbear_ramp_walker_inquiry_${state.modelId}.csv`;
    a.click();
  });

  // Keyboard shortcuts (Space: Play/Pause, R: Reset, 1-4: Switch Model)
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.code === 'Space' && state.mode === 'physics') {
      e.preventDefault();
      document.getElementById('btn-sim-play').click();
    } else if (e.key.toLowerCase() === 'r' && state.mode === 'physics') {
      resetSimulation();
    } else if (['1', '2', '3', '4'].includes(e.key)) {
      const ids = ['P01', 'W01', 'M01', 'L01'];
      document.querySelector(`button[data-model="${ids[Number(e.key) - 1]}"]`)?.click();
    }
  });
}

(async function init() {
  handleResize();
  bindUI();
  await loadData();
  await loadModel('P01');
  animate(performance.now());
})();
