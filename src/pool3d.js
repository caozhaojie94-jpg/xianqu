/* 闲趣 · 台球 WebGL 3D 渲染（Three.js r160, MIT） */
(function (global) {
  'use strict';
  if (!global.THREE) return;

  var TABLE_W = 1000;
  var TABLE_D = 520;
  var CENTER_X = 500;
  var CENTER_Z = 260;
  var FELT = { left: 44, right: 956, top: 44, bottom: 476 };

  function create(canvas, guideCanvas) {
    var THREE = global.THREE;
    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: canvas,
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance'
      });
    } catch (error) {
      return null;
    }
    if (!renderer) return null;

    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0x09110e);
    var camera = new THREE.PerspectiveCamera(36, TABLE_W / TABLE_D, 1, 6000);
    camera.userData.elevation = Math.PI / 3;

    var maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    var width = 1000;
    var height = 520;
    var dpr = 1;
    var raycaster = new THREE.Raycaster();
    var pointerNdc = new THREE.Vector2();
    var aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    /* ------------------------------------------------------------------ */
    /* 纹理                                                                */
    /* ------------------------------------------------------------------ */

    function makeWoodTexture() {
      var c = document.createElement('canvas');
      c.width = 1024;
      c.height = 512;
      var g = c.getContext('2d');
      var base = g.createLinearGradient(0, 0, 1024, 0);
      base.addColorStop(0, '#412014');
      base.addColorStop(0.24, '#74442b');
      base.addColorStop(0.52, '#935635');
      base.addColorStop(0.78, '#653324');
      base.addColorStop(1, '#47271b');
      g.fillStyle = base;
      g.fillRect(0, 0, 1024, 512);
      var seed = 7411;
      function rand() {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      }
      for (var i = 0; i < 180; i += 1) {
        var y = rand() * 512;
        g.beginPath();
        g.moveTo(-20, y);
        g.bezierCurveTo(220, y + (rand() - 0.5) * 16, 620, y + (rand() - 0.5) * 18, 1044, y + (rand() - 0.5) * 10);
        g.strokeStyle = rand() > 0.42 ? 'rgba(26,11,5,' + (0.06 + rand() * 0.18) + ')' : 'rgba(241,183,112,' + (0.025 + rand() * 0.075) + ')';
        g.lineWidth = 0.5 + rand() * 1.8;
        g.stroke();
      }
      for (var k = 0; k < 5; k += 1) {
        var kx = rand() * 1024;
        var ky = rand() * 512;
        for (var ring = 0; ring < 5; ring += 1) {
          g.beginPath();
          g.ellipse(kx, ky, 8 + ring * 7, 2.5 + ring * 2, -0.22, 0, Math.PI * 2);
          g.strokeStyle = 'rgba(20,8,3,0.11)';
          g.lineWidth = 1;
          g.stroke();
        }
      }
      var tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1, 1);
      tex.anisotropy = maxAnisotropy;
      return tex;
    }

    function makeFeltTexture() {
      // 一整张台呢，按球桌坐标烘焙灯下明暗、织纹和库边遮蔽。
      const c = document.createElement('canvas');
      c.width = 1536;
      c.height = 768;
      const g = c.getContext('2d');
      const pixels = g.createImageData(c.width, c.height);
      let seed = 1913;
      for (let j = 0; j < c.height; ++j) {
        const y = (j / c.height - 0.5) * TABLE_D;
        const edgeY = Math.max(0, 216 - Math.abs(y));
        const side = Math.exp(-edgeY / 7) * 0.38;
        const row = 1 - 0.15 * (y / 216) ** 2;
        for (let i = 0; i < c.width; ++i) {
          const x = (i / c.width - 0.5) * TABLE_W;
          const edgeX = Math.max(0, 456 - Math.abs(x));
          const pool = row * (1.08 - 0.21 * (x / 456) ** 2);
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          const grain = (seed / 4294967296 - 0.5) * 19 + (((i + j) & 2) ? -2 : 2);
          const light = pool * (1 - side) * (1 - 0.38 * Math.exp(-edgeX / 7));
          const n = 4 * (j * c.width + i);
          pixels.data[n] = 13 * light + grain * 0.42;
          pixels.data[n + 1] = 113 * light + grain;
          pixels.data[n + 2] = 100 * light + grain * 0.9;
          pixels.data[n + 3] = 255;
        }
      }
      g.putImageData(pixels, 0, 0);
      const texture = new THREE.CanvasTexture(c);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = maxAnisotropy;
      return texture;
    }

    function makeRoomTexture() {
      // 细长的顶灯和下方绿色台呢在球面上形成反光。
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#263138';
      g.fillRect(0, 0, c.width, 128);
      g.fillStyle = '#0d443b';
      g.fillRect(0, 128, c.width, 128);
      g.fillStyle = '#fff7e2';
      for (const x of [14, 142, 270, 398]) g.fillRect(x, 31, 96, 12);
      g.fillStyle = '#e6f6ff';
      g.fillRect(140, 69, 110, 7);
      g.fillRect(272, 69, 110, 7);
      const texture = new THREE.CanvasTexture(c);
      texture.mapping = THREE.EquirectangularReflectionMapping;
      texture.colorSpace = THREE.SRGBColorSpace;
      return texture;
    }

    function makeSoftShadowTexture() {
      var c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      var g = c.getContext('2d');
      var grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
      grad.addColorStop(0, 'rgba(0,0,0,0.55)');
      grad.addColorStop(0.52, 'rgba(0,0,0,0.24)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
      return new THREE.CanvasTexture(c);
    }

    var woodTexture = makeWoodTexture();
    var feltTexture = makeFeltTexture();
    var softShadowTexture = makeSoftShadowTexture();
    const room = makeRoomTexture();

    /* ------------------------------------------------------------------ */
    /* 材质                                                                */
    /* ------------------------------------------------------------------ */

    var woodMaterial = new THREE.MeshPhysicalMaterial({
      map: woodTexture,
      color: 0xffffff,
      roughness: 0.57,
      metalness: 0.04,
      clearcoat: 0.18,
      clearcoatRoughness: 0.5
    });
    var woodEdgeMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x2b170d,
      roughness: 0.38,
      metalness: 0.04,
      clearcoat: 0.2
    });
    var feltMaterial = new THREE.MeshStandardMaterial({
      map: feltTexture,
      color: 0xffffff,
      roughness: 0.96,
      metalness: 0
    });
    var cushionMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x126757,
      roughness: 0.82,
      metalness: 0,
      clearcoat: 0.06,
      sheen: 0.35,
      sheenRoughness: 0.8,
      sheenColor: 0x3d9e7d
    });
    var pocketMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x040404,
      roughness: 0.98,
      metalness: 0
    });
    var diamondMaterial = new THREE.MeshStandardMaterial({
      color: 0xe9dcc0,
      roughness: 0.5,
      metalness: 0.1
    });

    /* ------------------------------------------------------------------ */
    /* 桌面几何                                                            */
    /* ------------------------------------------------------------------ */

    function roundedShape(w, h, r) {
      var shape = new THREE.Shape();
      var x = -w / 2;
      var y = -h / 2;
      shape.moveTo(x + r, y);
      shape.lineTo(x + w - r, y);
      shape.quadraticCurveTo(x + w, y, x + w, y + r);
      shape.lineTo(x + w, y + h - r);
      shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      shape.lineTo(x + r, y + h);
      shape.quadraticCurveTo(x, y + h, x, y + h - r);
      shape.lineTo(x, y + r);
      shape.quadraticCurveTo(x, y, x + r, y);
      return shape;
    }


    function extrudeFlat(shape, depth, bevel, material) {
      var geo = new THREE.ExtrudeGeometry(shape, {
        depth: depth,
        bevelEnabled: bevel > 0,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 3,
        curveSegments: 18
      });
      geo.rotateX(-Math.PI / 2);
      var mesh = new THREE.Mesh(geo, material);
      return mesh;
    }

    function mapSurface(geometry) {
      // ExtrudeGeometry 的默认 UV 是模型坐标，直接重复会把木纹缩到一个像素以下。
      const { position, uv } = geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        uv.setXY(i, position.getX(i) / TABLE_W + 0.5, 0.5 - position.getZ(i) / TABLE_D);
      }
      return geometry;
    }

    function addSlab(parent, shape, bottom, depth, bevel, material) {
      const piece = extrudeFlat(shape, depth, bevel, material);
      mapSurface(piece.geometry);
      piece.position.y = bottom;
      piece.receiveShadow = true;
      parent.add(piece);
      return piece;
    }

    const table = new THREE.Group();
    scene.add(table);
    const trim = new THREE.MeshStandardMaterial({ color: 0xd8ad69, metalness: 0.46, roughness: 0.34 });
    const leather = new THREE.MeshStandardMaterial({ color: 0x211d1c, roughness: 0.53 });
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(4800, 3600),
      new THREE.MeshStandardMaterial({ color: 0x17232d, roughness: 1 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -85;
    floor.receiveShadow = true;
    scene.add(floor);
    const skirt = addSlab(table, roundedShape(987, 507, 31), -65, 53, 3, woodEdgeMaterial);
    skirt.castShadow = true;
    addSlab(table, roundedShape(991, 511, 33), -26, 2, 0.6, trim);
    addSlab(table, roundedShape(997, 517, 35), -20, 9, 1, leather);
    const railGroup = new THREE.Group();
    table.add(railGroup);
    const pocketPositions = [
      [-456, -216], [0, -216], [456, -216],
      [-456, 216], [0, 216], [456, 216]
    ];

    function resetMeshes(group) {
      for (const item of group.children) item.geometry.dispose();
      group.clear();
    }

    function buildRails(radius) {
      resetMeshes(railGroup);
      // 台呢和木框的开孔与物理引擎袋心重合，两种袋径随模式切换。
      const bed = roundedShape(968, 488, 22);
      const frame = roundedShape(TABLE_W, TABLE_D, 35);
      const opening = new THREE.Path();
      const d = 14;
      const depth = radius + 3;
      const corner = Math.asin(d / depth);
      const inset = Math.sqrt(depth * depth - d * d);
      opening.moveTo(-456 + inset, 216 + d);
      opening.lineTo(-inset, 216 + d);
      opening.absarc(0, 216, depth, Math.PI - corner, corner, true);
      opening.lineTo(456 - inset, 216 + d);
      opening.absarc(456, 216, depth, Math.PI - corner, corner - Math.PI / 2, true);
      opening.lineTo(456 + d, -216 + inset);
      opening.absarc(456, -216, depth, Math.PI / 2 - corner, corner - Math.PI, true);
      opening.lineTo(inset, -216 - d);
      opening.absarc(0, -216, depth, -corner, corner - Math.PI, true);
      opening.lineTo(-456 + inset, -216 - d);
      opening.absarc(-456, -216, depth, -corner, corner - 1.5 * Math.PI, true);
      opening.lineTo(-456 - d, 216 - inset);
      opening.absarc(-456, 216, depth, 1.5 * Math.PI - corner, corner, true);
      opening.closePath();
      frame.holes.push(opening);
      const rail = addSlab(railGroup, frame, -11, 27, 1.7, woodMaterial);
      rail.castShadow = true;

      for (const [x, z] of pocketPositions) {
        const hole = new THREE.Path();
        hole.absarc(x, -z, radius, 0, Math.PI * 2, true);
        bed.holes.push(hole);
        const liner = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.83, 12, 44), pocketMaterial);
        liner.position.set(x, -6, z);
        railGroup.add(liner);
        const angle = Math.atan2(-z / 216, x / 456);
        const half = x ? Math.PI * 0.7 : Math.PI * 0.48;
        const lip = new THREE.Shape();
        lip.absarc(x, -z, radius + 10, angle - half, angle + half, false);
        lip.absarc(x, -z, radius + 0.6, angle + half, angle - half, true);
        lip.closePath();
        addSlab(railGroup, lip, 0, 17.8, 1.1, leather);
        const pipe = new THREE.Mesh(new THREE.TorusGeometry(radius + 8, 0.75, 6, 40, half * 2), trim);
        pipe.rotation.order = 'YXZ';
        pipe.rotation.x = -Math.PI / 2;
        pipe.rotation.y = angle - half;
        pipe.position.set(x, 19.1, z);
        railGroup.add(pipe);
      }
      const felt = new THREE.Mesh(mapSurface(new THREE.ShapeGeometry(bed, 32).rotateX(-Math.PI / 2)), feltMaterial);
      felt.receiveShadow = true;
      railGroup.add(felt);

      function cushion(x, y, length, angle) {
        const shape = new THREE.Shape();
        const span = length / 2 - radius;
        shape.moveTo(-span, 0);
        shape.lineTo(span, 0);
        shape.lineTo(span + 6, 15);
        shape.lineTo(-span - 6, 15);
        shape.closePath();
        const mesh = addSlab(railGroup, shape, 1.7, 12.8, 1.55, cushionMaterial);
        mesh.position.set(x, 1.7, y);
        mesh.rotation.y = angle;
        mesh.castShadow = true;
      }
      for (const side of [-1, 1]) {
        cushion(side * 228, -216, 456, 0);
        cushion(side * 228, 216, 456, Math.PI);
        cushion(side * 456, 0, 432, -side * Math.PI / 2);
      }
    }

    const veneer = new THREE.MeshStandardMaterial({ color: 0xc99556, roughness: 0.53, metalness: 0.28 });
    function inlay(x, z, w, h) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(w, h), veneer);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(x, 17.81, z);
      table.add(strip);
    }
    for (const side of [-1, 1]) {
      for (const x of [-225, 225]) {
        inlay(x, side * 236, 387, 1.2);
        inlay(x, side * 253, 387, 1.2);
      }
      inlay(side * 477, 0, 1.2, 357);
      inlay(side * 492, 0, 1.2, 357);
    }
    const diamondGeo = new THREE.CircleGeometry(3.6, 4);
    function addDiamond(x, z, side) {
      const d = new THREE.Mesh(diamondGeo, diamondMaterial);
      d.rotation.x = -Math.PI / 2;
      d.scale.set(side ? 0.83 : 1.42, side ? 1.42 : 0.83, 1);
      d.position.set(x, 17.88, z);
      table.add(d);
    }
    for (const side of [-1, 1]) {
      for (const f of [-3, -2, -1, 1, 2, 3]) addDiamond(f * 114, side * 244, false);
      for (const f of [-1, 0, 1]) addDiamond(side * 484, f * 108, true);
    }

    var marks = new THREE.Group();
    table.add(marks);
    const markMaterial = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.2,
      depthWrite: false
    });
    function line(points) {
      var geo = new THREE.BufferGeometry().setFromPoints(points);
      var mesh = new THREE.Line(geo, markMaterial);
      mesh.position.y = 0.55;
      return mesh;
    }
    function updateMarks(mode) {
      resetMeshes(marks);
      var top = 44 - CENTER_Z;
      var bottom = 476 - CENTER_Z;
      if (mode === 'snooker') {
        var bx = 44 + (956 - 44) * 0.2 - CENTER_X;
        marks.add(line([new THREE.Vector3(bx, 0, top), new THREE.Vector3(bx, 0, bottom)]));
        var pts = [];
        for (var a = Math.PI / 2; a <= Math.PI * 1.5 + 0.001; a += 0.09) {
          pts.push(new THREE.Vector3(bx + Math.cos(a) * 72, 0, Math.sin(a) * 72));
        }
        marks.add(line(pts));
      } else {
        var hx = 44 + (956 - 44) * 0.22 - CENTER_X;
        marks.add(line([new THREE.Vector3(hx, 0, top), new THREE.Vector3(hx, 0, bottom)]));
        var fx = 44 + (956 - 44) * 0.72 - CENTER_X;
        marks.add(line([new THREE.Vector3(fx, 0, 0), new THREE.Vector3(fx + 1, 0, 0)]));
      }
    }

    /* ------------------------------------------------------------------ */
    /* 灯光                                                                */
    /* ------------------------------------------------------------------ */

    scene.add(new THREE.HemisphereLight(0xdcefff, 0x38281b, 1.14));

    var keyLight = new THREE.DirectionalLight(0xfff6e3, 2.35);
    keyLight.position.set(-215, 840, -178);
    keyLight.target.position.set(0, 0, 0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.left = -620;
    keyLight.shadow.camera.right = 620;
    keyLight.shadow.camera.top = 520;
    keyLight.shadow.camera.bottom = -520;
    keyLight.shadow.camera.near = 50;
    keyLight.shadow.camera.far = 2200;
    keyLight.shadow.bias = -0.00018;
    keyLight.shadow.normalBias = 0.28;
    keyLight.shadow.radius = 4;
    scene.add(keyLight);
    scene.add(keyLight.target);

    var rimLight = new THREE.DirectionalLight(0x9ed9ff, 0.8);
    rimLight.position.set(380, 560, 240);
    rimLight.target.position.set(0, 0, 0);
    scene.add(rimLight);
    scene.add(rimLight.target);

    var warmPool = new THREE.PointLight(0xffdeb4, 45000, 1200, 2);
    warmPool.position.set(-180, 400, 80);
    scene.add(warmPool);

    /* ------------------------------------------------------------------ */
    /* 球                                                                  */
    /* ------------------------------------------------------------------ */

    var ballGroup = new THREE.Group();
    scene.add(ballGroup);
    var ballMap = new Map();

    var ghost = null;
    var ghostRadius = 0;

    function makeBallTexture(ball) {
      var c = document.createElement('canvas');
      c.width = 512;
      c.height = 256;
      var g = c.getContext('2d');
      g.fillStyle = ball.stripe ? '#f8f2e5' : ball.hex || '#f5f2e9';
      g.fillRect(0, 0, 512, 256);
      if (ball.stripe) {
        g.fillStyle = ball.hex;
        g.fillRect(0, 68, 512, 120);
      }
      if (ball.number != null) {
        [128, 384].forEach(function (x) {
          g.beginPath();
          g.arc(x, 128, 46, 0, Math.PI * 2);
          g.fillStyle = '#fbf7ed';
          g.fill();
          g.strokeStyle = 'rgba(20,18,15,0.22)';
          g.lineWidth = 3;
          g.stroke();
          g.fillStyle = '#23211e';
          g.font = '800 66px Arial, sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(String(ball.number), x, 132);
        });
      }
      // Subtle surface grain helps the sphere read as polished resin.
      var grad = g.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, 'rgba(255,255,255,0.12)');
      grad.addColorStop(0.35, 'rgba(255,255,255,0)');
      grad.addColorStop(0.75, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.14)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 512, 256);
      var tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAnisotropy;
      return tex;
    }

    function disposeEntry(entry) {
      if (!entry) return;
      ballGroup.remove(entry.mesh);
      scene.remove(entry.shadow);
      if (entry.mesh.geometry) entry.mesh.geometry.dispose();
      if (entry.mesh.material) {
        if (entry.mesh.material.map) entry.mesh.material.map.dispose();
        entry.mesh.material.dispose();
      }
      if (entry.shadow.material) {
        entry.shadow.material.dispose();
      }
      if (entry.shadow.geometry) entry.shadow.geometry.dispose();
    }

    function makeEntry(ball, state, radius) {
      var r = radius || 11.5;
      var geo = new THREE.SphereGeometry(r, 40, 28);
      var material;
      if (state.mode === 'snooker') {
        material = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(ball.hex),
          roughness: 0.16,
          metalness: 0,
          clearcoat: 1,
          clearcoatRoughness: 0.06
        });
      } else {
        var tex = makeBallTexture(ball);
        material = new THREE.MeshPhysicalMaterial({
          map: tex,
          roughness: 0.17,
          metalness: 0,
          clearcoat: 1,
          clearcoatRoughness: 0.06
        });
      }
      material.envMap = room;
      material.envMapIntensity = 1.5;
      var mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      ballGroup.add(mesh);

      var shadowMat = new THREE.MeshBasicMaterial({
        map: softShadowTexture,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
        color: 0x000000
      });
      var shadow = new THREE.Mesh(new THREE.PlaneGeometry(r * 2.7, r * 2.1), shadowMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 3.4;
      shadow.renderOrder = 1;
      scene.add(shadow);
      return { mesh: mesh, shadow: shadow, radius: r };
    }

    // 木杆沿局部 -X 轴延伸，蓄力时整根杆沿瞄准方向后撤。
    const cuePivot = new THREE.Group();
    const cueStick = new THREE.Group();
    cuePivot.add(cueStick);
    scene.add(cuePivot);
    const maple = new THREE.MeshPhysicalMaterial({ color: 0xe3b677, roughness: 0.37, clearcoat: 0.36 });
    const ferrule = new THREE.MeshStandardMaterial({ color: 0xfff3cf, roughness: 0.42 });
    const chalk = new THREE.MeshStandardMaterial({ color: 0x437bb2, roughness: 0.92 });
    function cueSection(start, end, tipRadius, endRadius, material) {
      const part = new THREE.Mesh(new THREE.CylinderGeometry(tipRadius, endRadius, end - start, 18), material);
      part.rotation.z = -Math.PI / 2;
      part.position.x = -(start + end) / 2;
      part.castShadow = true;
      cueStick.add(part);
    }
    cueSection(0, 2.6, 2.3, 2.65, chalk);
    cueSection(2.6, 13, 2.65, 2.7, ferrule);
    cueSection(13, 153, 2.7, 4.35, maple);
    cueSection(153, 156, 4.36, 4.45, trim);
    cueSection(156, 163, 4.45, 4.52, leather);
    cueSection(163, 166, 4.52, 4.55, ferrule);
    cueSection(166, 221, 4.55, 5.25, woodMaterial);
    cueSection(221, 224, 5.25, 5.3, trim);
    cueSection(224, 360, 5.3, 6.1, leather);

    function updateCue(state, options) {
      const ball = state.balls.find(b => b.id === 0 && b.active);
      cuePivot.visible = Boolean(ball && state.phase === 'aiming' && Number.isFinite(options.angle));
      if (!cuePivot.visible) return;
      const back = options.ballRadius + 6 + 0.53 * options.pull;
      // 贴库时抬高杆尾，让杆身越过库边。
      const dx = Math.cos(options.angle);
      const dz = Math.sin(options.angle);
      const edge = Math.min(
        Math.abs((ball.x - (dx > 0 ? FELT.left : FELT.right)) / dx),
        Math.abs((ball.y - (dz > 0 ? FELT.top : FELT.bottom)) / dz)
      );
      const slope = Math.min(0.54, Math.max(0.05, (22 - options.ballRadius) / Math.max(edge, 1)));
      cuePivot.position.set(ball.x - CENTER_X, options.ballRadius, ball.y - CENTER_Z);
      cuePivot.rotation.y = -options.angle;
      cueStick.position.set(-back, back * slope, 0);
      cueStick.rotation.z = -Math.atan(slope);
    }

    const rollAxis = new THREE.Vector3();
    function updateBalls(state, radius, reset) {
      var seen = new Set();
      state.balls.forEach(function (ball) {
        seen.add(ball.id);
        var signature = [state.mode, ball.id, ball.hex, ball.stripe, ball.number, radius].join('|');
        var entry = ballMap.get(ball.id);
        if (!entry || entry.signature !== signature) {
          disposeEntry(entry);
          entry = makeEntry(ball, state, radius);
          entry.signature = signature;
          ballMap.set(ball.id, entry);
        }
        const mesh = entry.mesh;
        const x = ball.x - CENTER_X;
        const z = ball.y - CENTER_Z;
        if (reset || !entry.placed || !mesh.visible) {
          mesh.rotation.set(-camera.userData.elevation, 0, 0);
        } else if (ball.active) {
          const dx = x - mesh.position.x;
          const dz = z - mesh.position.z;
          const distance = Math.hypot(dx, dz);
          if (distance > 0.0001) {
            rollAxis.set(dz, 0, -dx).normalize();
            mesh.rotateOnWorldAxis(rollAxis, distance / radius);
          }
        }
        entry.placed = true;
        mesh.visible = Boolean(ball.active);
        entry.shadow.visible = mesh.visible;
        if (ball.active) {
          mesh.position.set(x, entry.radius, z);
          entry.shadow.position.set(x + 0.9, 0.42, z + 0.5);
        }
      });
      ballMap.forEach(function (entry, id) {
        if (seen.has(id)) return;
        disposeEntry(entry);
        ballMap.delete(id);
      });
    }

    function makeGhost(radius) {
      if (ghost && ghostRadius === radius) return;
      if (ghost) {
        scene.remove(ghost);
        ghost.geometry.dispose();
        ghost.material.dispose();
        ghost = null;
      }
      ghostRadius = radius;
      ghost = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 32, 22),
        new THREE.MeshPhysicalMaterial({
          color: 0xf7f1df,
          transparent: true,
          opacity: 0.72,
          roughness: 0.2,
          clearcoat: 0.8,
          emissive: 0x2e2d22,
          emissiveIntensity: 0.3
        })
      );
      scene.add(ghost);
    }

    function updateMarkers(state, options) {
      if (options && options.ghost && options.ghost.inside) {
        makeGhost(options.ballRadius);
        ghost.visible = true;
        ghost.position.set(options.ghost.x - CENTER_X, options.ballRadius, options.ghost.y - CENTER_Z);
        ghost.material.color.setHex(options.ghost.valid ? 0xf7f1df : 0xe26d64);
        ghost.material.opacity = 0.66;
      } else if (ghost) {
        ghost.visible = false;
      }
    }

    /* ------------------------------------------------------------------ */
    /* 接口                                                                */
    /* ------------------------------------------------------------------ */

    function resize(w, h, ratio) {
      width = w;
      height = h;
      dpr = ratio || 1;
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // 按可用区域取景。长焦透视保留桌身厚度，宽窗口适当降低视点。
      const elevation = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(68 - (camera.aspect - 2) * 26, 48, 72));
      const reach = 2180;
      const nearScale = 1 - (262 * Math.cos(elevation) + 20 * Math.sin(elevation)) / reach;
      const halfHeight = Math.max(508 / (camera.aspect * nearScale), 266 * Math.sin(elevation) + 41 * Math.cos(elevation));
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfHeight * 1.033 / reach));
      camera.userData.elevation = elevation;
      camera.position.set(0, reach * Math.sin(elevation), reach * Math.cos(elevation) + 10);
      camera.lookAt(0, 0, 10);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    }

    function update(state, options) {
      var opts = options || {};
      if (state.mode !== marks.userData.mode) {
        marks.userData.mode = state.mode;
        updateMarks(state.mode);
        const snooker = state.mode === 'snooker';
        feltMaterial.color.setHex(snooker ? 0xa6ff9a : 0xffffff);
        cushionMaterial.color.setHex(snooker ? 0x12623e : 0x126757);
      }
      const pocket = opts.pocketRadius || 24;
      if (railGroup.userData.radius !== pocket) {
        railGroup.userData.radius = pocket;
        buildRails(pocket);
      }
      aimPlane.constant = -(opts.ballRadius || 11.5);
      updateBalls(state, opts.ballRadius || 11.5, opts.reset);
      updateCue(state, opts);
      updateMarkers(state, opts);
    }

    function render() {
      renderer.render(scene, camera);
    }

    function project(x, y, elevation) {
      var r = elevation == null ? 11.5 : elevation;
      var v = new THREE.Vector3(x - CENTER_X, r, y - CENTER_Z);
      v.project(camera);
      return {
        x: (v.x * 0.5 + 0.5) * width,
        y: (-v.y * 0.5 + 0.5) * height
      };
    }

    function screenToWorld(clientX, clientY) {
      var rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      var p = raycaster.ray.intersectPlane(aimPlane, new THREE.Vector3());
      if (!p) return null;
      return { x: p.x + CENTER_X, y: p.z + CENTER_Z };
    }

    return {
      resize: resize,
      update: update,
      render: render,
      project: project,
      screenToWorld: screenToWorld,
      dispose: function () {
        renderer.dispose();
      }
    };
  }

  global.LeisurePool3D = { create: create };
})(window);
