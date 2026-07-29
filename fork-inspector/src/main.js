import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import dat from 'dat.gui';

// Import only the JS glue code
import openCascade from 'opencascade.js';

// --- 1. Vehicle & Motor Presets ---
const PRESETS = {
  "2020 Yamaha R1 (Current Bike)": {
    forkType: "USD",
    forkLength: 740,
    upperClampDiameter: 50,
    lowerClampDiameter: 54,
    stanchionDiameter: 43,
    stanchionSpacing: 210,
    tripleClampOffset: 30,
    steeringRake: 24.0,
    steeringLockLimit: 33.0,
    asetekBaseZOffset: -120, // Distance down from upper clamp
    asetekBaseXOffset: -40,  // Offset behind steering stem
    asetekBaseYOffset: 0,
    steeringAngle: 0
  }
};

let params = { ...PRESETS["2020 Yamaha R1 (Current Bike)"], presetName: "2020 Yamaha R1 (Current Bike)" };

const ASETEK = {
  width: 130,   // Y-axis width
  height: 120,  // X-axis depth
  length: 180,  // Z-axis body length
  shaftRadius: 25,
  shaftLength: 80
};

let oc = null;
let scene, camera, renderer, controls;
let forkAssemblyGroup, pivotGroup;

// --- 2. Initialize Three.js ---
function initThree() {
  THREE.Object3D.DefaultUp.set(0, 0, 1);

  const container = document.getElementById('app');
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x121212);

  camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 10000);
  camera.position.set(-800, 600, 400);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(window.devicePixelRatio);
  container.appendChild(renderer.domElement);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0, 200);
  controls.update();

  scene.add(new THREE.AmbientLight(0xffffff, 0.5));
  const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
  dirLight.position.set(500, 500, 1000);
  scene.add(dirLight);

  const grid = new THREE.GridHelper(2000, 40, 0x444444, 0x222222);
  grid.rotation.x = Math.PI / 2;
  scene.add(grid);

  forkAssemblyGroup = new THREE.Group();
  scene.add(forkAssemblyGroup);

  window.addEventListener('resize', onWindowResize);
  animate();
}

function animate() {
  requestAnimationFrame(animate);
  renderer.render(scene, camera);
}

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

// --- 3. Construct Geometry ---
function rebuildScene() {
  while(forkAssemblyGroup.children.length > 0) forkAssemblyGroup.remove(forkAssemblyGroup.children[0]);

  const rakeRad = (params.steeringRake * Math.PI) / 180;
  const steerRad = (params.steeringAngle * Math.PI) / 180;

  // Pivot local transform group
  pivotGroup = new THREE.Group();
  pivotGroup.position.set(0, 0, 300);
  pivotGroup.rotation.y = -rakeRad;
  pivotGroup.rotation.z = steerRad;
  forkAssemblyGroup.add(pivotGroup);

  // Materials
  const forkMat = new THREE.MeshStandardMaterial({ color: 0x00d2ff, metalness: 0.8, roughness: 0.2 });
  const clampMat = new THREE.MeshStandardMaterial({ color: 0xffaa00, metalness: 0.7, roughness: 0.3 });
  const motorMat = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.8, roughness: 0.3 });

  // 1. Fork Legs
  [-1, 1].forEach(side => {
    const yPos = (side * params.stanchionSpacing) / 2;
    const radius = params.upperClampDiameter / 2;
    
    const forkGeo = new THREE.CylinderGeometry(radius, radius, params.forkLength, 32);
    forkGeo.rotateX(Math.PI / 2);
    const forkMesh = new THREE.Mesh(forkGeo, forkMat);
    forkMesh.position.set(params.tripleClampOffset, yPos, -params.forkLength / 2);
    pivotGroup.add(forkMesh);
  });

  // 2. Triple Clamps
  const clampWidth = params.stanchionSpacing + params.upperClampDiameter * 1.5;
  const upperClampGeo = new THREE.BoxGeometry(40, clampWidth, 25);
  const upperClampMesh = new THREE.Mesh(upperClampGeo, clampMat);
  upperClampMesh.position.set(params.tripleClampOffset, 0, 0);
  pivotGroup.add(upperClampMesh);

  // 3. Asetek Motor - Fixed Alignment directly behind Upper Clamp
  const motorGroup = new THREE.Group();
  motorGroup.position.set(
    params.asetekBaseXOffset, 
    params.asetekBaseYOffset, 
    params.asetekBaseZOffset
  );
  pivotGroup.add(motorGroup);

  const motorBox = new THREE.Mesh(new THREE.BoxGeometry(ASETEK.height, ASETEK.width, ASETEK.length), motorMat);
  motorBox.position.set(-ASETEK.height / 2, 0, 0);
  motorGroup.add(motorBox);

  // Run Realtime WASM / JS Analytics
  performClearanceCheck();
}

// --- 4. OpenCascade WASM Exact Calculation ---
function performClearanceCheck() {
  const clearanceEl = document.getElementById('min-clearance');
  const badgeEl = document.getElementById('status-badge');

  if (!oc) {
    // Spatial Fallback
    const clearance = (params.stanchionSpacing / 2) - (params.upperClampDiameter / 2) - (ASETEK.width / 2);
    clearanceEl.innerText = `${clearance.toFixed(1)} mm`;
    return;
  }

  try {
    const upDir = new oc.gp_Dir_4(0, 0, 1);

    // Build Left Fork Cylinder
    const forkPnt = new oc.gp_Pnt_3(params.tripleClampOffset, -params.stanchionSpacing / 2, -params.forkLength / 2);
    const forkAxis = new oc.gp_Ax2_3(forkPnt, upDir);
    const forkSolid = new oc.BRepPrimAPI_MakeCylinder_3(forkAxis, params.upperClampDiameter / 2, params.forkLength).Shape();

    // Build Motor Casing Solid
    const motorPnt = new oc.gp_Pnt_3(params.asetekBaseXOffset - ASETEK.height, -ASETEK.width / 2, params.asetekBaseZOffset - ASETEK.length / 2);
    const motorAxis = new oc.gp_Ax2_3(motorPnt, upDir);
    const motorSolid = new oc.BRepPrimAPI_MakeBox_3(motorAxis, ASETEK.height, ASETEK.width, ASETEK.length).Shape();

    // Compute Min Distance
    const extrema = new oc.BRepExtrema_DistShapeShape_2(forkSolid, motorSolid, oc.Extrema_ExtFlag.Extrema_ExtFlag_MIN);
    extrema.Perform();

    if (extrema.IsDone()) {
      const dist = extrema.Value();
      clearanceEl.innerText = `${dist.toFixed(2)} mm`;

      if (dist <= 0.001) {
        badgeEl.innerText = "EXACT COLLISION CONFIRMED";
        badgeEl.className = "status-badge status-overlap";
      } else {
        badgeEl.innerText = "EXACT CAD CLEAR";
        badgeEl.className = "status-badge status-clear";
      }
    }
  } catch (err) {
    console.error("CAD Engine error:", err);
  }
}

// --- 5. Export STEP Solid File ---
function exportSTEP() {
  if (!oc) return;

  const writer = new oc.STEPControl_Writer_1();
  oc.Interface_Static.SetCVal("write.step.unit", "MM");

  const upDir = new oc.gp_Dir_4(0, 0, 1);
  const forkPnt = new oc.gp_Pnt_3(params.tripleClampOffset, -params.stanchionSpacing / 2, -params.forkLength / 2);
  const forkAxis = new oc.gp_Ax2_3(forkPnt, upDir);
  const forkSolid = new oc.BRepPrimAPI_MakeCylinder_3(forkAxis, params.upperClampDiameter / 2, params.forkLength).Shape();

  writer.Transfer(forkSolid, oc.STEPControl_StepModelType.STEPControl_AsIs, true);

  const filename = "Fork_Assembly_Solid.step";
  writer.Write(filename);

  const fileData = oc.FS.readFile(filename, { encoding: 'binary' });
  const blob = new Blob([fileData.buffer], { type: 'application/step' });

  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

// --- 6. WASM Initializer ---
async function initCADEngine() {
  try {
    // Point Emscripten directly to the public asset URL
    oc = await openCascade({
      locateFile: (path) => {
        if (path.endsWith('.wasm')) return '/opencascade.full.wasm';
        return path;
      }
    });

    document.getElementById('cad-mode').innerText = 'OpenCascade WASM';
    document.getElementById('cad-mode').style.color = '#00d2ff';

    const stepBtn = document.getElementById('step-btn');
    stepBtn.innerText = 'Download STEP Solid File';
    stepBtn.disabled = false;
    stepBtn.onclick = exportSTEP;

    rebuildScene();
  } catch (e) {
    console.error("OpenCascade WASM initialization failed:", e);
  }
}

// Launch App
document.addEventListener('DOMContentLoaded', () => {
  initThree();
  rebuildScene();
  initCADEngine();
});