import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { 
  Gamepad2, Shield, Sword, Zap, Volume2, VolumeX, Play, RotateCcw, 
  HelpCircle, Award, Compass, Heart, Sparkles, ChevronUp 
} from 'lucide-react';

// --- Procedural Audio Manager (Web Audio API) ---
class SoundManager {
  private ctx: AudioContext | null = null;
  public muted: boolean = false;

  private init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  playJump() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(450, this.ctx.currentTime + 0.15);
    
    gain.gain.setValueAtTime(0.2, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.15);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.15);
  }

  playAttack() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;

    const bufferSize = this.ctx.sampleRate * 0.12;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const output = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      output[i] = Math.random() * 2 - 1;
    }

    const whiteNoise = this.ctx.createBufferSource();
    whiteNoise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1200, this.ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(300, this.ctx.currentTime + 0.12);
    filter.Q.value = 3;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.3, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.12);

    whiteNoise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    whiteNoise.start();
    whiteNoise.stop(this.ctx.currentTime + 0.12);
  }

  playInteract() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(440, this.ctx.currentTime);
    osc.frequency.setValueAtTime(660, this.ctx.currentTime + 0.08);
    osc.frequency.setValueAtTime(880, this.ctx.currentTime + 0.16);

    gain.gain.setValueAtTime(0.25, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.3);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.3);
  }

  playHit() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(120, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(40, this.ctx.currentTime + 0.2);

    gain.gain.setValueAtTime(0.3, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.2);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.2);
  }
}

const soundManager = new SoundManager();

// Terrain height function matching procedural plane geometry
function getTerrainHeight(vx: number, vz: number): number {
  // Broad, overlapping hill shapes create a readable fantasy landscape without sharp spikes.
  const rolling = Math.sin(vx * 0.027 + Math.sin(vz * 0.018) * 1.4) * 4.2
    + Math.cos(vz * 0.031 - vx * 0.012) * 3.1
    + Math.sin((vx + vz) * 0.019) * 2.2;
  const ridge = Math.max(0, Math.sin(vx * 0.018 + vz * 0.011)) * 2.8;
  const rawHeight = rolling + ridge;

  // Blend gently into level ground around the spawn clearing and village square.
  const smoothStep = (a: number, b: number, value: number) => {
    const t = Math.max(0, Math.min(1, (value - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const startBlend = smoothStep(11, 23, Math.hypot(vx, vz));
  const villageBlend = smoothStep(25, 39, Math.hypot(vx, vz + 46));
  return rawHeight * Math.min(startBlend, villageBlend);
}

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const joystickAreaRef = useRef<HTMLDivElement>(null);
  const minimapRef = useRef<HTMLCanvasElement>(null);
  const [gameState, setGameState] = useState<'title' | 'playing'>('title');
  const [score, setScore] = useState(0);
  const [health, setHealth] = useState(100);
  const [muted, setMuted] = useState(false);
  const [questText, setQuestText] = useState('Explore the realm & collect crystals!');
  const [interactionPrompt, setInteractionPrompt] = useState<string | null>(null);

  const inputRef = useRef({
    moveX: 0,
    moveY: 0,
    lookDeltaX: 0,
    lookDeltaY: 0,
    keys: { w: false, a: false, s: false, d: false, space: false, j: false, e: false }
  });

  const gameRef = useRef<{
    renderer?: THREE.WebGLRenderer;
    scene?: THREE.Scene;
    camera?: THREE.PerspectiveCamera;
    player?: THREE.Group;
    playerVelocity?: THREE.Vector3;
    playerAngleY?: number;
    playerAngleX?: number;
    crystals?: { mesh: THREE.Group; id: number; collected: boolean }[];
    enemies?: { mesh: THREE.Group; velocity: THREE.Vector3; patrolTimer: number }[];
    chests?: { mesh: THREE.Group; opened: boolean; reward: string }[];
    doors?: { pivot: THREE.Group; opened: boolean; position: THREE.Vector3 }[];
    swordMesh?: THREE.Group;
    attackAnimTimer?: number;
  }>({});

  // Action handlers available across component
  const handleAttack = () => {
    soundManager.playAttack();
    if (gameRef.current.attackAnimTimer !== undefined) {
      gameRef.current.attackAnimTimer = 15;
    }
    const enemies = gameRef.current.enemies || [];
    const player = gameRef.current.player;
    if (player) {
      enemies.forEach((enemy) => {
        if (player.position.distanceTo(enemy.mesh.position) < 3.5) {
          soundManager.playHit();
          enemy.mesh.position.addScaledVector(player.position.clone().sub(enemy.mesh.position).normalize(), -3);
          setScore((s) => s + 25);
          setQuestText('Slime defeated! (+25 pts)');
          setTimeout(() => setQuestText('Explore the realm & collect crystals!'), 2500);
        }
      });
    }
  };

  const handleJump = () => {
    const vel = gameRef.current.playerVelocity;
    const player = gameRef.current.player;
    if (vel && player) {
      const floorY = getTerrainHeight(player.position.x, player.position.z);
      if (player.position.y <= floorY + 0.05) {
        vel.y = 0.28;
        soundManager.playJump();
      }
    }
  };

  const handleInteract = () => {
    soundManager.playInteract();
    const player = gameRef.current.player;
    if (!player) return;
    const doors = gameRef.current.doors || [];
    let nearestDoor: typeof doors[number] | undefined;
    let nearestDoorDistance = 3.4;
    doors.forEach((door) => {
      const distance = player.position.distanceTo(door.position);
      if (distance < nearestDoorDistance) { nearestDoor = door; nearestDoorDistance = distance; }
    });
    if (nearestDoor) {
      nearestDoor.opened = !nearestDoor.opened;
      nearestDoor.pivot.rotation.y = nearestDoor.opened ? -Math.PI * 0.48 : 0;
      setQuestText(nearestDoor.opened ? 'Door opened' : 'Door closed');
      return;
    }
    const chests = gameRef.current.chests || [];
    chests.forEach((chest) => {
      if (!chest.opened && player.position.distanceTo(chest.mesh.position) < 3.5) {
        chest.opened = true;
        chest.mesh.rotation.y += 0.8;
        setScore((score) => score + 50);
        setQuestText(`Opened Chest! Found ${chest.reward}`);
        setTimeout(() => setQuestText('Explore the realm & collect crystals!'), 3000);
      }
    });
  };

  useEffect(() => {
    if (gameState !== 'playing') return;
    const container = containerRef.current;
    if (!container) return;

    // --- Three.js Scene Setup ---
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x87ceeb);
    scene.fog = new THREE.FogExp2(0x87ceeb, 0.012);

    const camera = new THREE.PerspectiveCamera(75, container.clientWidth / container.clientHeight, 0.1, 1000);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.replaceChildren(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // --- Lighting ---
    const ambientLight = new THREE.AmbientLight(0xddeeff, 0.48);
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0xd8edff, 0x596044, 0.82);
    hemiLight.position.set(0, 50, 0);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xffe7c2, 2.0);
    dirLight.position.set(-35, 55, 24);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1536;
    dirLight.shadow.mapSize.height = 1536;
    const d = 82;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    dirLight.shadow.camera.near = 1;
    dirLight.shadow.camera.far = 180;
    dirLight.shadow.bias = -0.00025;
    dirLight.shadow.normalBias = 0.035;
    dirLight.shadow.radius = 4;
    scene.add(dirLight);

    // Volumetric mesh shafts removed: large transparent cones caused visible triangular overlays.
    // Keep atmospheric depth subtle through scene fog and directional lighting instead.

    // --- Procedural PBR Textures & Materials ---
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#4a8532';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 4000; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? '#3b6e27' : '#5ba03c';
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
    }
    const grassTexture = new THREE.CanvasTexture(canvas);
    grassTexture.wrapS = THREE.RepeatWrapping;
    grassTexture.wrapT = THREE.RepeatWrapping;
    grassTexture.repeat.set(40, 40);
    grassTexture.colorSpace = THREE.SRGBColorSpace;
    grassTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const groundMat = new THREE.MeshStandardMaterial({
      map: grassTexture,
      roughness: 0.85,
      metalness: 0.05,
    });

    const groundGeo = new THREE.PlaneGeometry(300, 300, 144, 144);
    const posAttribute = groundGeo.attributes.position;
    for (let i = 0; i < posAttribute.count; i++) {
      const vx = posAttribute.getX(i);
      const vy = posAttribute.getY(i);
      const z = getTerrainHeight(vx, -vy);
      posAttribute.setZ(i, z);
    }
    groundGeo.computeVertexNormals();

    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // --- Medieval Village: level building pad, curved road and landmarks ---
    // PBR-friendly medieval material palette with varied albedo and roughness.
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x938a78, roughness: 0.94, metalness: 0.015 });
    const darkStoneMat = new THREE.MeshStandardMaterial({ color: 0x514b43, roughness: 0.96 });
    const timberMat = new THREE.MeshStandardMaterial({ color: 0x57351f, roughness: 0.82, metalness: 0.01 });
    const plasterMat = new THREE.MeshStandardMaterial({ color: 0xd8c49b, roughness: 0.91 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x873f32, roughness: 0.78, metalness: 0.025 });
    const roofMaterials = [roofMat,
      new THREE.MeshStandardMaterial({ color: 0x596b58, roughness: 0.82 }),
      new THREE.MeshStandardMaterial({ color: 0x66504a, roughness: 0.86 }),
      new THREE.MeshStandardMaterial({ color: 0xa45d3e, roughness: 0.8 })
    ];
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x8a7658, roughness: 1 });

    // A continuous, gently winding dirt road connects the starting clearing to town.
    const roadPoints = [
      new THREE.Vector3(0, 0, 3),
      new THREE.Vector3(1.5, 0, -9),
      new THREE.Vector3(-3, 0, -20),
      new THREE.Vector3(-1, 0, -31),
      new THREE.Vector3(0, 0, -42)
    ];
    const roadCurve = new THREE.CatmullRomCurve3(roadPoints);
    const roadSamples = roadCurve.getPoints(34);
    for (let i = 0; i < roadSamples.length - 1; i++) {
      const a = roadSamples[i], b = roadSamples[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const length = Math.hypot(dx, dz);
      const segment = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.12, length + 0.25), roadMat);
      const heightA = getTerrainHeight(a.x, a.z);
      const heightB = getTerrainHeight(b.x, b.z);
      segment.position.set((a.x + b.x) / 2, (heightA + heightB) / 2 + 0.08, (a.z + b.z) / 2);
      segment.rotation.order = 'YXZ';
      segment.rotation.y = Math.atan2(dx, dz);
      segment.rotation.x = -Math.atan2(heightB - heightA, length);
      segment.receiveShadow = true;
      scene.add(segment);
    }

    const doors: { pivot: THREE.Group; opened: boolean; position: THREE.Vector3 }[] = [];
    const houseCollisionData: { x: number; z: number; rotation: number; width: number; depth: number; thickness: number; doorWidth: number; hasDoor: boolean }[] = [];
    const createHouse = (x: number, z: number, rotation: number, scale = 1, style = 0) => {
      const house = new THREE.Group();
      const width = 5.2 * scale, depth = 4.4 * scale, wallHeight = 3.2 * scale;
      const wallThickness = 0.28 * scale;
      const doorWidth = 1.25 * scale;
      const addWall = (w: number, h: number, d: number, px: number, py: number, pz: number) => {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), plasterMat);
        wall.position.set(px, py, pz);
        wall.castShadow = true; wall.receiveShadow = true; house.add(wall);
      };
      // Four independent wall sections leave a real doorway opening in the front.
      addWall(wallThickness, wallHeight, depth, -width / 2 + wallThickness / 2, wallHeight / 2, 0);
      addWall(wallThickness, wallHeight, depth, width / 2 - wallThickness / 2, wallHeight / 2, 0);
      addWall(width, wallHeight, wallThickness, 0, wallHeight / 2, -depth / 2 + wallThickness / 2);
      const frontSegment = (width - doorWidth) / 2;
      addWall(frontSegment, wallHeight, wallThickness, -(doorWidth / 2 + frontSegment / 2), wallHeight / 2, depth / 2 - wallThickness / 2);
      addWall(frontSegment, wallHeight, wallThickness, doorWidth / 2 + frontSegment / 2, wallHeight / 2, depth / 2 - wallThickness / 2);
      // A simple interior floor makes the room read as a usable space.
      const floor = new THREE.Mesh(new THREE.BoxGeometry(width - wallThickness, 0.12 * scale, depth - wallThickness), new THREE.MeshStandardMaterial({ color: 0x80684f, roughness: 0.95 }));
      floor.position.y = 0.04 * scale; floor.receiveShadow = true; house.add(floor);
      houseCollisionData.push({ x, z, rotation, width, depth, thickness: wallThickness, doorWidth, hasDoor: style === 0 });

      // Timber framing on the front facade.
      for (const side of [-1, 1]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.16 * scale, wallHeight + 0.08, 0.18 * scale), timberMat);
        beam.position.set(side * width * 0.38, wallHeight / 2, depth / 2 + 0.04);
        house.add(beam);
      }
      const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(width + 0.2, 0.18 * scale, 0.2 * scale), timberMat);
      crossBeam.position.set(0, wallHeight * 0.68, depth / 2 + 0.05);
      house.add(crossBeam);

      // Two clean pitched roof planes meet at a central ridge (no oversized box slabs).
      const roofHalfWidth = width * 0.5 + 0.42 * scale;
      const roofDepth = depth * 0.5 + 0.48 * scale;
      const ridgeY = wallHeight + 1.55 * scale;
      const eaveY = wallHeight - 0.06 * scale;
      const makeRoofPlane = (leftSide: boolean) => {
        const xEdge = leftSide ? -roofHalfWidth : roofHalfWidth;
        const geometry = new THREE.BufferGeometry();
        const vertices = leftSide
          ? [xEdge, eaveY, -roofDepth, 0, ridgeY, -roofDepth, 0, ridgeY, roofDepth, xEdge, eaveY, roofDepth]
          : [0, ridgeY, -roofDepth, xEdge, eaveY, -roofDepth, xEdge, eaveY, roofDepth, 0, ridgeY, roofDepth];
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
        geometry.setIndex([0, 1, 2, 0, 2, 3]);
        geometry.computeVertexNormals();
        const roof = new THREE.Mesh(geometry, roofMaterials[style % roofMaterials.length]);
        roof.material.side = THREE.DoubleSide;
        roof.castShadow = true;
        roof.receiveShadow = true;
        house.add(roof);
      };
      makeRoofPlane(true);
      makeRoofPlane(false);

      const doorPivot = new THREE.Group();
      doorPivot.position.set(-0.475 * scale, 0.9 * scale, depth / 2 + 0.1);
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.95 * scale, 1.8 * scale, 0.12), timberMat);
      door.position.set(0.475 * scale, 0, 0);
      door.castShadow = true;
      doorPivot.add(door);
      house.add(doorPivot);
      if (style === 0) {
        const worldDoorPosition = new THREE.Vector3(0, 0.9 * scale, depth / 2 + 0.1);
        worldDoorPosition.applyAxisAngle(new THREE.Vector3(0, 1, 0), rotation);
        worldDoorPosition.add(new THREE.Vector3(x, getTerrainHeight(x, z), z));
        // Keep the NPC cottage entrance open so the character is visible and reachable.
        doorPivot.rotation.y = -Math.PI * 0.48;
        doors.push({ pivot: doorPivot, opened: true, position: worldDoorPosition });
      }
      const windowMat = new THREE.MeshStandardMaterial({ color: 0x6b9ba0, emissive: 0x18383b, roughness: 0.35 });
      for (const wx of [-1, 1]) {
        const window = new THREE.Mesh(new THREE.BoxGeometry(0.62 * scale, 0.78 * scale, 0.1), windowMat);
        window.position.set(wx * 1.55 * scale, 1.9 * scale, depth / 2 + 0.09);
        house.add(window);
      }
      house.position.set(x, getTerrainHeight(x, z), z);
      house.rotation.y = rotation;
      scene.add(house);
    };

    createHouse(-12, -37, 0, 1.05, 0);
    createHouse(12, -37, Math.PI, 1.08, 1);
    createHouse(-13, -52, 0.12, 0.9, 2);
    createHouse(13, -52, -0.12, 0.92, 3);
    createHouse(-4, -62, Math.PI / 2, 0.82, 1);
    createHouse(5, -62, -Math.PI / 2, 0.82, 2);
    
    // Ghost Lady NPC: load the existing fully-rigged GLTF and add a lightweight procedural idle animation.
    const npcHome = new THREE.Group();
    npcHome.position.set(-12, getTerrainHeight(-12, -37), -37);
    scene.add(npcHome);
    const npcLoader = new GLTFLoader();
    let npcModel: THREE.Object3D | null = null;
    const npcRestPose: { bone: THREE.Bone; quaternion: THREE.Quaternion }[] = [];
    let npcLookYaw = 0;
    npcLoader.load('/Ghost_Lady.gltf', (gltf) => {
      npcModel = gltf.scene;
      npcModel.scale.setScalar(1);
      const bounds = new THREE.Box3().setFromObject(npcModel!);
      const size = bounds.getSize(new THREE.Vector3());
      const targetHeight = 1.72;
      if (size.y > 0) npcModel!.scale.setScalar(targetHeight / size.y);
      const scaledBounds = new THREE.Box3().setFromObject(npcModel!);
      npcModel!.position.y -= scaledBounds.min.y;
      npcModel!.traverse((object) => {
        if ((object as THREE.Mesh).isMesh) {
          const mesh = object as THREE.Mesh;
          mesh.castShadow = true; mesh.receiveShadow = true;
          if (mesh.material) {
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            mats.forEach((mat) => { if ('roughness' in mat) (mat as THREE.MeshStandardMaterial).roughness = Math.max(0.58, (mat as THREE.MeshStandardMaterial).roughness ?? 0.8); });
          }
        }
        if ((object as THREE.Bone).isBone) npcRestPose.push({ bone: object as THREE.Bone, quaternion: object.quaternion.clone() });
      });
      npcHome.add(npcModel!);
      // Place her in the centre of the room, clear of the doorway.
      npcModel!.position.set(0, npcModel!.position.y, -0.35);
      npcHome.rotation.y = 0;
    }, undefined, (error) => console.error('Could not load Ghost_Lady.gltf', error));


    // Village well in the central square.
    const well = new THREE.Group();
    const wellBase = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.5, 0.9, 12), stoneMat);
    wellBase.position.y = 0.45; wellBase.castShadow = true; well.add(wellBase);
    const wellWater = new THREE.Mesh(new THREE.CircleGeometry(1.12, 16), new THREE.MeshStandardMaterial({ color: 0x397f9a, roughness: 0.2, metalness: 0.15 }));
    wellWater.rotation.x = -Math.PI / 2; wellWater.position.y = 0.92; well.add(wellWater);
    const wellPostMat = new THREE.MeshStandardMaterial({ color: 0x4a2d1b });
    for (const x of [-1.15, 1.15]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.3, 0.18), wellPostMat);
      post.position.set(x, 1.55, 0); well.add(post);
    }
    const wellRoof = new THREE.Mesh(new THREE.ConeGeometry(1.8, 1.25, 4), roofMat);
    wellRoof.position.y = 2.9; wellRoof.rotation.y = Math.PI / 4; well.add(wellRoof);
    well.position.set(0, 0, -46); scene.add(well);

    // Distant keep: a visual destination beyond the village, not a heavy detailed structure.
    const castle = new THREE.Group();
    const keep = new THREE.Mesh(new THREE.BoxGeometry(15, 10, 11), darkStoneMat);
    keep.position.y = 5; keep.castShadow = true; castle.add(keep);
    const towerPositions = [[-7, -5], [7, -5], [-7, 5], [7, 5]];
    towerPositions.forEach(([tx, tz]) => {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.35, 14, 8), stoneMat);
      tower.position.set(tx, 7, tz); tower.castShadow = true; castle.add(tower);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(2.55, 3.2, 8), roofMat);
      cap.position.set(tx, 15.4, tz); castle.add(cap);
    });
    const gate = new THREE.Mesh(new THREE.BoxGeometry(3, 5, 0.35), timberMat);
    gate.position.set(0, 2.5, 5.7); castle.add(gate);
    castle.position.set(0, getTerrainHeight(0, -105), -105);
    scene.add(castle);

    // --- Remote woodland pond: moved away from the village and reduced in scale ---
    const pondX = 66, pondZ = -78, pondRadius = 9;
    const pondBedY = getTerrainHeight(pondX, pondZ) - 0.48;
    const pondBed = new THREE.Mesh(
      new THREE.CircleGeometry(pondRadius + 1.5, 40),
      new THREE.MeshStandardMaterial({ color: 0x655d43, roughness: 1 })
    );
    pondBed.rotation.x = -Math.PI / 2;
    pondBed.position.set(pondX, pondBedY, pondZ);
    pondBed.receiveShadow = true;
    scene.add(pondBed);

    const waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x397f91, roughness: 0.22, metalness: 0.05,
      clearcoat: 0.8, clearcoatRoughness: 0.16,
      transparent: true, opacity: 0.88
    });
    const water = new THREE.Mesh(new THREE.CircleGeometry(pondRadius, 48), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(pondX, getTerrainHeight(pondX, pondZ) - 0.12, pondZ);
    water.receiveShadow = true;
    scene.add(water);

    const shoreline = new THREE.Mesh(
      new THREE.TorusGeometry(pondRadius + 0.35, 0.55, 5, 48),
      new THREE.MeshStandardMaterial({ color: 0x7c7655, roughness: 1 })
    );
    shoreline.rotation.x = -Math.PI / 2;
    shoreline.position.set(pondX, getTerrainHeight(pondX, pondZ) - 0.02, pondZ);
    scene.add(shoreline);

    // Reeds and small stones make the water read as a natural woodland feature.
    const reedMat = new THREE.MeshStandardMaterial({ color: 0x788044, roughness: 0.95 });
    for (let i = 0; i < 18; i++) {
      const angle = (i / 18) * Math.PI * 2;
      const x = pondX + Math.cos(angle) * (pondRadius + 0.8);
      const z = pondZ + Math.sin(angle) * (pondRadius + 0.8);
      const reed = new THREE.Mesh(new THREE.ConeGeometry(0.12, 1.15, 5), reedMat);
      reed.position.set(x, getTerrainHeight(x, z) + 0.52, z);
      reed.rotation.z = (Math.random() - 0.5) * 0.28;
      scene.add(reed);
    }

    // --- Trees ---
    const createTree = (x: number, z: number) => {
      const treeGroup = new THREE.Group();
      const trunkGeo = new THREE.CylinderGeometry(0.5, 0.8, 4, 8);
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6e4726, roughness: 0.9 });
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 2;
      trunk.castShadow = true;
      treeGroup.add(trunk);

      const foliageMat = new THREE.MeshStandardMaterial({ color: 0x2e6b28, roughness: 0.7 });
      const foliageMat2 = new THREE.MeshStandardMaterial({ color: 0x388231, roughness: 0.7 });
      
      const cone1 = new THREE.Mesh(new THREE.ConeGeometry(3, 3.5, 7), foliageMat);
      cone1.position.y = 4.5;
      cone1.castShadow = true;
      treeGroup.add(cone1);

      const cone2 = new THREE.Mesh(new THREE.ConeGeometry(2.3, 3, 7), foliageMat2);
      cone2.position.y = 6.5;
      cone2.castShadow = true;
      treeGroup.add(cone2);

      const terrainY = getTerrainHeight(x, z);
      treeGroup.position.set(x, terrainY, z);
      const scale = 0.8 + Math.random() * 0.5;
      treeGroup.scale.set(scale, scale, scale);
      scene.add(treeGroup);
    };

    for (let i = 0; i < 45; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 25 + Math.random() * 110;
      createTree(Math.cos(angle) * radius, Math.sin(angle) * radius);
    }

    // --- Player & Camera Setup ---
    const player = new THREE.Group();
    player.position.set(0, getTerrainHeight(0, 0), 0);
    scene.add(player);

    const swordGroup = new THREE.Group();
    const hiltGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6);
    const hiltMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.5 });
    const hilt = new THREE.Mesh(hiltGeo, hiltMat);
    swordGroup.add(hilt);

    const bladeGeo = new THREE.BoxGeometry(0.08, 0.9, 0.03);
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0xf3f4f6, roughness: 0.1, metalness: 0.95 });
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    blade.position.y = 0.6;
    swordGroup.add(blade);

    swordGroup.position.set(0.4, -0.3, -0.6);
    swordGroup.rotation.x = Math.PI / 4;
    camera.add(swordGroup);
    scene.add(camera);

    // --- Collectibles ---
    const crystals: { mesh: THREE.Group; id: number; collected: boolean }[] = [];
    const crystalGeo = new THREE.OctahedronGeometry(0.5);
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0xa855f7,
      emissive: 0x9333ea,
      emissiveIntensity: 0.8,
      roughness: 0.1,
      metalness: 0.5,
    });

    for (let i = 0; i < 12; i++) {
      const cGroup = new THREE.Group();
      const mesh = new THREE.Mesh(crystalGeo, crystalMat);
      mesh.castShadow = true;
      cGroup.add(mesh);
      const angle = Math.random() * Math.PI * 2;
      const dist = 8 + Math.random() * 45;
      const cx = Math.cos(angle) * dist;
      const cz = Math.sin(angle) * dist;
      cGroup.position.set(cx, getTerrainHeight(cx, cz) + 0.6, cz);
      scene.add(cGroup);
      crystals.push({ mesh: cGroup, id: i, collected: false });
    }

    // --- Chests ---
    const chests: { mesh: THREE.Group; opened: boolean; reward: string }[] = [];
    const chestPositions = [
      { x: 12, z: 10, reward: 'Legendary Ruby (+50 Score)' },
      { x: -15, z: -14, reward: 'Golden Chalice (+30 Score)' },
      { x: 5, z: -25, reward: 'Magic Potion (Full Health)' }
    ];

    chestPositions.forEach((cp) => {
      const chestGroup = new THREE.Group();
      const boxGeo = new THREE.BoxGeometry(1.2, 0.8, 0.8);
      const boxMat = new THREE.MeshStandardMaterial({ color: 0x854d0e, roughness: 0.6 });
      const box = new THREE.Mesh(boxGeo, boxMat);
      box.position.y = 0.4;
      box.castShadow = true;
      chestGroup.add(box);
      chestGroup.position.set(cp.x, getTerrainHeight(cp.x, cp.z), cp.z);
      scene.add(chestGroup);
      chests.push({ mesh: chestGroup, opened: false, reward: cp.reward });
    });

    // --- Slimes ---
    const enemies: { mesh: THREE.Group; velocity: THREE.Vector3; patrolTimer: number }[] = [];
    for (let i = 0; i < 5; i++) {
      const slimeGroup = new THREE.Group();
      const slimeGeo = new THREE.SphereGeometry(0.7, 16, 16);
      slimeGeo.scale(1, 0.7, 1);
      const slimeMat = new THREE.MeshStandardMaterial({
        color: 0x10b981,
        roughness: 0.2,
        metalness: 0.1,
        transparent: true,
        opacity: 0.9,
      });
      const slime = new THREE.Mesh(slimeGeo, slimeMat);
      slime.position.y = 0.5;
      slime.castShadow = true;
      slimeGroup.add(slime);
      const angle = Math.random() * Math.PI * 2;
      const dist = 15 + Math.random() * 30;
      const ex = Math.cos(angle) * dist;
      const ez = Math.sin(angle) * dist;
      slimeGroup.position.set(ex, getTerrainHeight(ex, ez), ez);
      scene.add(slimeGroup);
      enemies.push({
        mesh: slimeGroup,
        velocity: new THREE.Vector3((Math.random() - 0.5) * 0.05, 0, (Math.random() - 0.5) * 0.05),
        patrolTimer: Math.random() * 100
      });
    }

    const playerVelocity = new THREE.Vector3(0, 0, 0);
    let playerAngleY = 0;
    let playerAngleX = 0;
    const gravity = 0.015;
    const moveSpeed = 0.21; // Faster, responsive traversal (was 0.12 per frame).

    gameRef.current = {
      renderer,
      scene,
      camera,
      player,
      playerVelocity,
      playerAngleY,
      playerAngleX,
      crystals,
      enemies,
      chests,
      swordMesh: swordGroup,
      attackAnimTimer: 0,
    };

    // Keyboard handlers
    const handleKeyDown = (e: KeyboardEvent) => {
      const k = inputRef.current.keys;
      if (e.key === 'w' || e.key === 'W' || e.key === 'ArrowUp') k.w = true;
      if (e.key === 'a' || e.key === 'A' || e.key === 'ArrowLeft') k.a = true;
      if (e.key === 's' || e.key === 'S' || e.key === 'ArrowDown') k.s = true;
      if (e.key === 'd' || e.key === 'D' || e.key === 'ArrowRight') k.d = true;
      if (e.key === ' ' || e.key === 'Spacebar') {
        const floorY = getTerrainHeight(player.position.x, player.position.z);
        if (!k.space && player.position.y <= floorY + 0.05) {
          playerVelocity.y = 0.28;
          soundManager.playJump();
        }
        k.space = true;
      }
      if (e.key === 'j' || e.key === 'J' || e.key === 'f' || e.key === 'F') {
        if (!k.j) handleAttack();
        k.j = true;
      }
      if (e.key === 'e' || e.key === 'E') {
        if (!k.e) handleInteract();
        k.e = true;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const k = inputRef.current.keys;
      if (e.key === 'w' || e.key === 'W' || e.key === 'ArrowUp') k.w = false;
      if (e.key === 'a' || e.key === 'A' || e.key === 'ArrowLeft') k.a = false;
      if (e.key === 's' || e.key === 'S' || e.key === 'ArrowDown') k.s = false;
      if (e.key === 'd' || e.key === 'D' || e.key === 'ArrowRight') k.d = false;
      if (e.key === ' ' || e.key === 'Spacebar') k.space = false;
      if (e.key === 'j' || e.key === 'J' || e.key === 'f' || e.key === 'F') k.j = false;
      if (e.key === 'e' || e.key === 'E') k.e = false;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    // Animation Loop
    let frameId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      frameId = requestAnimationFrame(animate);

      const elapsedTime = clock.getElapsedTime();
      const inp = inputRef.current;
      let dx = inp.moveX;
      let dz = inp.moveY;
      const k = inp.keys;

      if (k.w) dz -= 1;
      if (k.s) dz += 1;
      if (k.a) dx -= 1;
      if (k.d) dx += 1;

      playerAngleY -= inp.lookDeltaX * 0.004;
      playerAngleX -= inp.lookDeltaY * 0.004;
      playerAngleX = Math.max(-Math.PI / 2.5, Math.min(Math.PI / 2.5, playerAngleX));

      inp.lookDeltaX = 0;
      inp.lookDeltaY = 0;

      const len = Math.sqrt(dx * dx + dz * dz);
      if (len > 0) {
        const moveDir = new THREE.Vector3(dx, 0, dz).normalize();
        moveDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), playerAngleY);
        const nextX = player.position.x + moveDir.x * moveSpeed;
        const nextZ = player.position.z + moveDir.z * moveSpeed;
        const collidesAt = (worldX: number, worldZ: number) => houseCollisionData.some((h) => {
          const dx = worldX - h.x, dz = worldZ - h.z;
          const c = Math.cos(h.rotation), sn = Math.sin(h.rotation);
          const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
          const radius = 0.34;
          const sideHit = Math.abs(Math.abs(lx) - h.width / 2) < h.thickness / 2 + radius && Math.abs(lz) < h.depth / 2 + radius;
          const backHit = Math.abs(lz + h.depth / 2) < h.thickness / 2 + radius && Math.abs(lx) < h.width / 2 + radius;
          const frontBand = Math.abs(lz - h.depth / 2) < h.thickness / 2 + radius;
          const inDoorOpening = Math.abs(lx) < h.doorWidth / 2 - radius * 0.35;
          const frontHit = frontBand && Math.abs(lx) < h.width / 2 + radius && (!inDoorOpening || !h.hasDoor);
          return sideHit || backHit || frontHit;
        });
        // Resolve each axis independently so the player can slide along walls.
        if (!collidesAt(nextX, player.position.z)) player.position.x = nextX;
        if (!collidesAt(player.position.x, nextZ)) player.position.z = nextZ;
      }

      const floorY = getTerrainHeight(player.position.x, player.position.z);

      playerVelocity.y -= gravity;
      player.position.y += playerVelocity.y;

      if (player.position.y <= floorY) {
        player.position.y = floorY;
        playerVelocity.y = 0;
      }

      const isMoving = len > 0.08;
      const walkBob = isMoving ? Math.sin(elapsedTime * 11) * 0.035 : 0;
      camera.position.copy(player.position).add(new THREE.Vector3(0, 1.6 + walkBob, 0));
      camera.rotation.order = 'YXZ';
      camera.rotation.y = playerAngleY;
      camera.rotation.x = playerAngleX;

      if (gameRef.current.attackAnimTimer && gameRef.current.attackAnimTimer > 0) {
        gameRef.current.attackAnimTimer--;
        swordGroup.rotation.z = Math.sin(gameRef.current.attackAnimTimer * 0.6) * 1.2;
      } else {
        swordGroup.rotation.z = 0;
      }

      crystals.forEach((c) => {
        if (!c.collected) {
          c.mesh.rotation.y += 0.02;
          const baseY = getTerrainHeight(c.mesh.position.x, c.mesh.position.z);
          c.mesh.position.y = baseY + 0.6 + Math.sin(elapsedTime * 3 + c.id) * 0.2;
          if (player.position.distanceTo(c.mesh.position) < 1.8) {
            c.collected = true;
            c.mesh.visible = false;
            soundManager.playInteract();
            setScore((s) => s + 10);
            setQuestText('Crystal collected! +10 pts');
            setTimeout(() => setQuestText('Explore the greenland & collect crystals!'), 2000);
          }
        }
      });

      enemies.forEach((en) => {
        en.patrolTimer++;
        if (en.patrolTimer > 150) {
          en.velocity.set((Math.random() - 0.5) * 0.04, 0, (Math.random() - 0.5) * 0.04);
          en.patrolTimer = 0;
        }
        en.mesh.position.add(en.velocity);
        en.mesh.position.y = getTerrainHeight(en.mesh.position.x, en.mesh.position.z);
      });

      let nearInteractable = false;
      let promptText = 'Press [E] or Tap Interact';
      doors.forEach((door) => {
        if (player.position.distanceTo(door.position) < 3.4) {
          nearInteractable = true;
          promptText = door.opened ? 'Close Door • [E]' : 'Open Door • [E]';
        }
      });
      chests.forEach((chest) => {
        if (!chest.opened && player.position.distanceTo(chest.mesh.position) < 3.5) nearInteractable = true;
      });
      setInteractionPrompt(nearInteractable ? promptText : null);

      // Draw a lightweight fixed-world minimap; the player marker rotates with view direction.
      const mapCanvas = minimapRef.current;
      if (mapCanvas) {
        const mapCtx = mapCanvas.getContext('2d');
        if (mapCtx) {
          const w = mapCanvas.width, h = mapCanvas.height;
          const sx = (x: number) => w / 2 + x * 0.82;
          const sy = (z: number) => h / 2 + z * 0.82;
          mapCtx.clearRect(0, 0, w, h);
          mapCtx.fillStyle = 'rgba(10, 18, 19, 0.88)';
          mapCtx.fillRect(0, 0, w, h);
          mapCtx.strokeStyle = 'rgba(174, 196, 166, 0.16)';
          mapCtx.lineWidth = 1;
          for (let grid = -80; grid <= 80; grid += 20) {
            mapCtx.beginPath(); mapCtx.moveTo(sx(grid), 0); mapCtx.lineTo(sx(grid), h); mapCtx.stroke();
            mapCtx.beginPath(); mapCtx.moveTo(0, sy(grid)); mapCtx.lineTo(w, sy(grid)); mapCtx.stroke();
          }
          // Main village road
          mapCtx.beginPath();
          [[0,3],[1.5,-9],[-3,-20],[-1,-31],[0,-42]].forEach(([x,z],i) => {
            if (i === 0) mapCtx.moveTo(sx(x),sy(z)); else mapCtx.lineTo(sx(x),sy(z));
          });
          mapCtx.strokeStyle = '#b99a6a'; mapCtx.lineWidth = 4; mapCtx.lineCap = 'round'; mapCtx.stroke();
          // Village buildings
          mapCtx.fillStyle = '#d7b98b';
          [[-12,-37],[12,-37],[-13,-52],[13,-52],[-4,-62],[5,-62]].forEach(([x,z]) => {
            mapCtx.fillRect(sx(x)-3,sy(z)-3,6,6);
          });
          // Pond landmark
          mapCtx.beginPath(); mapCtx.arc(sx(66),sy(-78),7.4,0,Math.PI*2);
          mapCtx.fillStyle = '#3d9bb2'; mapCtx.fill();
          mapCtx.strokeStyle = '#9ad9d9'; mapCtx.lineWidth = 1.5; mapCtx.stroke();
          // Player arrow
          const px = sx(player.position.x), py = sy(player.position.z);
          mapCtx.save(); mapCtx.translate(px,py); mapCtx.rotate(-playerAngleY);
          mapCtx.beginPath(); mapCtx.moveTo(0,-8); mapCtx.lineTo(5.5,6); mapCtx.lineTo(0,3.5); mapCtx.lineTo(-5.5,6); mapCtx.closePath();
          mapCtx.fillStyle = '#67f0ad'; mapCtx.fill();
          mapCtx.strokeStyle = '#eafff3'; mapCtx.lineWidth = 1.2; mapCtx.stroke();
          mapCtx.restore();
        }
      }

      // Keep the imported arm rig in its authored rest pose. The previous shoulder
      // offsets twisted the clavicles out of alignment and made the arms disappear.
      // Head tracking is applied around the character's true vertical axis in each
      // bone parent's coordinate space (not the head bone's tilted local forward axis).
      if (npcModel) {
        const t = elapsedTime;
        const toPlayerX = player.position.x - npcHome.position.x;
        const toPlayerZ = player.position.z - npcHome.position.z;
        let wantedYaw = Math.atan2(toPlayerX, toPlayerZ) - npcHome.rotation.y;
        wantedYaw = Math.atan2(Math.sin(wantedYaw), Math.cos(wantedYaw));
        wantedYaw = THREE.MathUtils.clamp(wantedYaw, -Math.PI / 2, Math.PI / 2);
        npcLookYaw += (wantedYaw - npcLookYaw) * 0.085;

        npcHome.updateMatrixWorld(true);
        const parentWorldQ = new THREE.Quaternion();
        const parentWorldInverse = new THREE.Quaternion();
        const verticalAxisInParent = new THREE.Vector3();
        npcRestPose.forEach(({ bone, quaternion }) => {
          const name = bone.name.toLowerCase();
          bone.quaternion.copy(quaternion);

          if (name.includes('spine') || name.includes('chest')) {
            bone.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(
              new THREE.Vector3(0, 0, 1), Math.sin(t * 1.15) * 0.008
            ));
          }

          // Apply yaw only to the neck and head, using world-up converted into
          // the current parent space so the turn stays horizontal.
          if (name.includes('neck') || name.includes('head')) {
            bone.parent?.updateWorldMatrix(true, false);
            bone.parent?.getWorldQuaternion(parentWorldQ);
            parentWorldInverse.copy(parentWorldQ).invert();
            verticalAxisInParent.set(0, 1, 0).applyQuaternion(parentWorldInverse).normalize();
            const share = name.includes('neck') ? 0.38 : 0.62;
            const idleNod = name.includes('head') ? Math.sin(t * 0.55) * 0.012 : 0;
            bone.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(
              verticalAxisInParent, npcLookYaw * share + idleNod
            ));
            bone.updateMatrixWorld(true);
          }
        });
        npcHome.position.y = getTerrainHeight(-12, -37) + Math.sin(t * 1.7) * 0.012;
      }

      renderer.render(scene, camera);
    };

    animate();

    const handleResize = () => {
      if (!container || !renderer || !camera) return;
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(frameId);
      renderer.dispose();
      if (container) container.replaceChildren();
    };
  }, [gameState]);

  // Touch handlers attached to container, ignoring touches that originate on UI buttons or joystick
  const activeTouchesRef = useRef<Map<number, { type: 'move' | 'look'; startX: number; startY: number; lastX: number; lastY: number }>>(new Map());

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    // If touch is on action buttons or top HUD, let those elements handle it natively without container interception
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('.pointer-events-auto')) {
      return;
    }

    e.preventDefault();
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];

      let isInsideJoystick = false;
      if (joystickAreaRef.current) {
        const rect = joystickAreaRef.current.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        // A movement touch must begin inside the visible circular base, never in an outside dead zone.
        const radius = Math.min(rect.width, rect.height) * 0.46;
        isInsideJoystick = Math.hypot(touch.clientX - centerX, touch.clientY - centerY) <= radius;
      }

      const type = (isInsideJoystick && !Array.from(activeTouchesRef.current.values()).some(t => t.type === 'move')) ? 'move' : 'look';

      activeTouchesRef.current.set(touch.identifier, {
        type,
        startX: type === 'move' && joystickAreaRef.current ? joystickAreaRef.current.getBoundingClientRect().left + joystickAreaRef.current.offsetWidth / 2 : touch.clientX,
        startY: type === 'move' && joystickAreaRef.current ? joystickAreaRef.current.getBoundingClientRect().top + joystickAreaRef.current.offsetHeight / 2 : touch.clientY,
        lastX: touch.clientX,
        lastY: touch.clientY
      });
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      const tData = activeTouchesRef.current.get(touch.identifier);
      if (!tData) continue;

      e.preventDefault();
      const dx = touch.clientX - tData.lastX;
      const dy = touch.clientY - tData.lastY;

      if (tData.type === 'move') {
        const totalDx = touch.clientX - tData.startX;
        const totalDy = touch.clientY - tData.startY;
        const dist = Math.sqrt(totalDx * totalDx + totalDy * totalDy);
        const maxDist = 42;
        const clampedX = dist > maxDist ? (totalDx / dist) * maxDist : totalDx;
        const clampedY = dist > maxDist ? (totalDy / dist) * maxDist : totalDy;

        inputRef.current.moveX = clampedX / maxDist;
        inputRef.current.moveY = clampedY / maxDist;

        const thumb = document.getElementById('move-joystick-thumb');
        if (thumb) {
          thumb.style.transform = `translate(${clampedX}px, ${clampedY}px)`;
        }
      } else {
        inputRef.current.lookDeltaX = dx;
        inputRef.current.lookDeltaY = dy;
      }

      tData.lastX = touch.clientX;
      tData.lastY = touch.clientY;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      const tData = activeTouchesRef.current.get(touch.identifier);
      if (tData) {
        if (tData.type === 'move') {
          inputRef.current.moveX = 0;
          inputRef.current.moveY = 0;
          const thumb = document.getElementById('move-joystick-thumb');
          if (thumb) {
            thumb.style.transform = 'translate(0px, 0px)';
          }
        }
        activeTouchesRef.current.delete(touch.identifier);
      }
    }
  };

  const mouseLookRef = useRef<{ active: boolean; lastX: number; lastY: number }>({ active: false, lastX: 0, lastY: 0 });

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;
    mouseLookRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!mouseLookRef.current.active || e.buttons !== 1) return;
    const dx = e.clientX - mouseLookRef.current.lastX;
    const dy = e.clientY - mouseLookRef.current.lastY;
    inputRef.current.lookDeltaX = dx;
    inputRef.current.lookDeltaY = dy;
    mouseLookRef.current.lastX = e.clientX;
    mouseLookRef.current.lastY = e.clientY;
  };

  const handleMouseUp = () => {
    mouseLookRef.current.active = false;
  };

  return (
    <div className="relative w-full h-screen overflow-hidden bg-zinc-950 font-sans select-none touch-none">
      <div 
        ref={containerRef} 
        className="absolute inset-0 w-full h-full cursor-crosshair touch-none"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
      />

      {/* Crosshair */}
      {gameState === 'playing' && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-30">
          <div className="w-2 h-2 rounded-full bg-white/70 border border-black/50 shadow" />
        </div>
      )}

      {/* --- TITLE SCREEN --- */}
      {gameState === 'title' && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-gradient-to-b from-emerald-950/95 via-zinc-900/98 to-zinc-950 p-6 text-white">
          <div className="max-w-md w-full text-center space-y-6">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-semibold">
              <Sparkles className="w-4 h-4" /> THE FORGOTTEN REALM • OPEN WORLD
            </div>
            
            <h1 className="text-4xl font-extrabold tracking-tight text-emerald-400">
              The Forgotten Realm
            </h1>

            <p className="text-zinc-300 text-sm leading-relaxed">
              Move with joystick, look around, and tap attack, jump, or interact simultaneously!
            </p>

            <button
              onClick={() => setGameState('playing')}
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 text-zinc-950 font-bold text-lg shadow-xl shadow-emerald-500/25 transition-transform active:scale-95 cursor-pointer flex items-center justify-center gap-2"
            >
              <Play className="w-5 h-5 fill-current" /> Start Game
            </button>
          </div>
        </div>
      )}

      {/* --- MOBILE HUD & CONTROLS --- */}
      {gameState === 'playing' && (
        <>
          {/* Top Status Bar */}
          <div className="absolute top-3 left-3 right-3 flex items-center justify-between z-40 pointer-events-none">
            <div className="flex items-center gap-2 pointer-events-auto">
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900/80 border border-zinc-700/60 text-white text-xs shadow">
                <Award className="w-4 h-4 text-amber-400" />
                <span className="font-black text-amber-300 tabular-nums">{score}</span>
              </div>
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900/80 border border-zinc-700/60 text-white text-xs shadow">
                <Heart className="w-4 h-4 text-red-500 fill-current" />
                <span className="font-bold">{health}%</span>
              </div>
            </div>

            <div className="flex items-center gap-2 pointer-events-auto">
              <button
                onClick={() => setMuted(!muted)}
                className="p-2 rounded-xl bg-zinc-900/80 border border-zinc-700/60 text-zinc-300 shadow cursor-pointer"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                onClick={() => setGameState('title')}
                className="p-2 rounded-xl bg-zinc-900/80 border border-zinc-700/60 text-zinc-300 shadow cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Minimap: fixed world overview with player heading, village road and pond */}
          <div className="absolute top-14 right-3 z-40 pointer-events-none">
            <div className="rounded-2xl overflow-hidden border border-emerald-300/50 shadow-xl bg-zinc-950/80 p-1">
              <canvas ref={minimapRef} width={164} height={164} className="block w-28 h-28 sm:w-36 sm:h-36 rounded-xl" />
              <div className="px-1 pt-1 flex items-center justify-between text-[9px] font-semibold tracking-wider text-emerald-200/90">
                <span>WORLD MAP</span><span>▲ YOU</span>
              </div>
            </div>
          </div>

          {/* Quest / Prompt Banner */}
          <div className="absolute top-16 left-1/2 transform -translate-x-1/2 z-40 pointer-events-none text-center px-4 w-full">
            <div className="inline-block px-3 py-1 rounded-full bg-zinc-900/85 border border-zinc-700 text-emerald-300 text-xs font-medium shadow">
              {questText}
            </div>
            {interactionPrompt && (
              <div className="mt-1 animate-bounce inline-block px-3 py-1 rounded-lg bg-amber-500 border border-amber-300 text-zinc-950 font-bold text-xs shadow">
                {interactionPrompt}
              </div>
            )}
          </div>

          {/* --- BOTTOM CONTROLS --- */}
          {/* Bottom Left: Move Joystick UI & Bounding Ref */}
          <div 
            ref={joystickAreaRef}
            className="absolute bottom-6 left-6 z-40 flex items-center justify-center w-28 h-28 rounded-full bg-zinc-900/30 border border-zinc-700/40 pointer-events-none"
          >
            <div className="relative w-full h-full rounded-full flex items-center justify-center">
              <div
                id="move-joystick-thumb"
                className="w-12 h-12 rounded-full bg-emerald-500/80 border border-emerald-300 shadow pointer-events-none transform"
                style={{ transform: 'translate(0px, 0px)' }}
              />
            </div>
          </div>

          {/* Bottom Right: Action Buttons (with pointer-events-auto and touchStart bypass) */}
          <div className="absolute bottom-6 right-6 z-40 flex flex-col gap-2 items-center pointer-events-auto">
            {/* Interact Button */}
            <button
              onTouchStart={(e) => { e.stopPropagation(); handleInteract(); }}
              onClick={handleInteract}
              className="w-12 h-12 rounded-full bg-amber-600 border border-amber-300 text-white flex items-center justify-center shadow active:scale-95 cursor-pointer touch-manipulation"
              title="Interact"
            >
              <Zap className="w-5 h-5" />
            </button>

            {/* Jump Button */}
            <button
              onTouchStart={(e) => { e.stopPropagation(); handleJump(); }}
              onClick={handleJump}
              className="w-12 h-12 rounded-full bg-teal-600 border border-teal-300 text-white flex items-center justify-center shadow active:scale-95 cursor-pointer touch-manipulation"
              title="Jump"
            >
              <ChevronUp className="w-6 h-6" />
            </button>

            {/* Attack Button */}
            <button
              onTouchStart={(e) => { e.stopPropagation(); handleAttack(); }}
              onClick={handleAttack}
              className="w-16 h-16 rounded-full bg-red-600 border border-red-300 text-white flex items-center justify-center shadow active:scale-95 cursor-pointer touch-manipulation"
              title="Attack"
            >
              <Sword className="w-7 h-7" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
