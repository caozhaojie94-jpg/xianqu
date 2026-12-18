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
    renderer.toneMappingExposure = 1.08;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0x09110e);
    var camera = new THREE.PerspectiveCamera(36, TABLE_W / TABLE_D, 1, 6000);
    camera.position.set(0, 690, 820);
    camera.lookAt(0, -8, 12);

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
      base.addColorStop(0, '#2b160b');
      base.addColorStop(0.24, '#5b331c');
      base.addColorStop(0.52, '#6e4327');
      base.addColorStop(0.78, '#4a2815');
      base.addColorStop(1, '#2a140a');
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
      tex.repeat.set(1.8, 1.3);
      tex.anisotropy = maxAnisotropy;
      return tex;
    }

    function makeFeltTexture() {
      var c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      var g = c.getContext('2d');
      g.fillStyle = '#0f6a51';
      g.fillRect(0, 0, 256, 256);
      var seed = 1913;
      function rand() {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      }
      for (var i = 0; i < 9000; i += 1) {
        g.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.038)';
        g.fillRect(rand() * 256, rand() * 256, 0.8 + rand() * 1.2, 0.8 + rand() * 1.2);
      }
      var tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(6, 3.2);
      tex.anisotropy = maxAnisotropy;
      return tex;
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

    /* ------------------------------------------------------------------ */
    /* 材质                                                                */
    /* ------------------------------------------------------------------ */

    var woodMaterial = new THREE.MeshPhysicalMaterial({
      map: woodTexture,
      color: 0xffffff,
      roughness: 0.34,
      metalness: 0.05,
      clearcoat: 0.55,
      clearcoatRoughness: 0.24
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
      color: 0x0b5e47,
      roughness: 0.82,
      metalness: 0,
      clearcoat: 0.06,
      sheen: 0.35,
      sheenRoughness: 0.8,
      sheenColor: 0x3d9e7d
    });
    var pocketMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x030605,
      roughness: 0.98,
      metalness: 0
    });
    var rimMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x24130b,
      roughness: 0.32,
      metalness: 0.35,
      clearcoat: 0.4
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

    function roundedHole(w, h, r) {
      var path = new THREE.Path();
      var x = -w / 2;
      var y = -h / 2;
      path.moveTo(x + r, y);
      path.lineTo(x + w - r, y);
      path.quadraticCurveTo(x + w, y, x + w, y + r);
      path.lineTo(x + w, y + h - r);
      path.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      path.lineTo(x + r, y + h);
      path.quadraticCurveTo(x, y + h, x, y + h - r);
      path.lineTo(x, y + r);
      path.quadraticCurveTo(x, y, x + r, y);
      return path;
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

    var table = new THREE.Group();
    scene.add(table);

    var floor = new THREE.Mesh(
      new THREE.PlaneGeometry(3600, 2800),
      new THREE.MeshStandardMaterial({ color: 0x0a120f, roughness: 1, metalness: 0 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -64;
    floor.receiveShadow = true;
    scene.add(floor);

    var base = extrudeFlat(roundedShape(1000, 520, 34), 60, 2.4, woodMaterial);
    base.position.y = -66;
    base.receiveShadow = true;
    base.castShadow = true;
    table.add(base);

    var rail = extrudeFlat(roundedShape(1000, 520, 34), 24, 2.2, woodMaterial);
    rail.geometry.holes = [];
    var railShape = roundedShape(1000, 520, 34);
    railShape.holes.push(roundedHole(924, 444, 18));
    rail.geometry.dispose();
    rail.geometry = new THREE.ExtrudeGeometry(railShape, {
      depth: 24,
      bevelEnabled: true,
      bevelThickness: 2.2,
      bevelSize: 2.2,
      bevelSegments: 3,
      curveSegments: 18
    });
    rail.geometry.rotateX(-Math.PI / 2);
    rail.position.y = 0;
    rail.castShadow = true;
    rail.receiveShadow = true;
    table.add(rail);

    var cushionShape = roundedShape(938, 458, 19);
    cushionShape.holes.push(roundedHole(912, 432, 8));
    var cushion = extrudeFlat(cushionShape, 14, 1.3, cushionMaterial);
    cushion.position.y = 0;
    cushion.castShadow = true;
    cushion.receiveShadow = true;
    table.add(cushion);

    var felt = new THREE.Mesh(new THREE.PlaneGeometry(912, 432), feltMaterial);
    felt.rotation.x = -Math.PI / 2;
    felt.position.y = 2.2;
    felt.receiveShadow = true;
    table.add(felt);

    var pocketGroup = new THREE.Group();
    table.add(pocketGroup);
    var pocketPositions = [
      [FELT.left, FELT.top],
      [CENTER_X, FELT.top],
      [FELT.right, FELT.top],
      [FELT.left, FELT.bottom],
      [CENTER_X, FELT.bottom],
      [FELT.right, FELT.bottom]
    ];
    pocketPositions.forEach(function (pos) {
      var r = 24;
      var disc = new THREE.Mesh(new THREE.CircleGeometry(r, 40), pocketMaterial);
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(pos[0] - CENTER_X, 27.4, pos[1] - CENTER_Z);
      disc.receiveShadow = true;
      pocketGroup.add(disc);
      var ring = new THREE.Mesh(new THREE.TorusGeometry(r + 1, 3.1, 10, 40), rimMaterial);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(pos[0] - CENTER_X, 27.8, pos[1] - CENTER_Z);
      ring.castShadow = true;
      pocketGroup.add(ring);
    });

    var diamondGeo = new THREE.CircleGeometry(3.8, 4);
    function addDiamond(x, z) {
      var d = new THREE.Mesh(diamondGeo, diamondMaterial);
      d.rotation.x = -Math.PI / 2;
      d.rotation.z = Math.PI / 4;
      d.position.set(x - CENTER_X, 26.7, z - CENTER_Z);
      table.add(d);
    }
    [0.18, 0.36, 0.64, 0.82].forEach(function (f) {
      var x = FELT.left + (FELT.right - FELT.left) * f;
      addDiamond(x, 21);
      addDiamond(x, 499);
      var y = FELT.top + (FELT.bottom - FELT.top) * f;
      addDiamond(19, y);
      addDiamond(981, y);
    });

    var marks = new THREE.Group();
    table.add(marks);
    var markMaterial = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.2,
      depthWrite: false
    });
    function line(points) {
      var geo = new THREE.BufferGeometry().setFromPoints(points);
      var mesh = new THREE.Line(geo, markMaterial);
      mesh.position.y = 3.3;
      return mesh;
    }
    function updateMarks(mode) {
      while (marks.children.length) {
        var child = marks.children.pop();
        if (child.geometry) child.geometry.dispose();
      }
      var cx = 0;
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
        cx = 0;
      }
    }

    /* ------------------------------------------------------------------ */
    /* 灯光                                                                */
    /* ------------------------------------------------------------------ */

    scene.add(new THREE.HemisphereLight(0xd6e8df, 0x1a130d, 0.95));

    var keyLight = new THREE.DirectionalLight(0xfff1d4, 2.7);
    keyLight.position.set(-320, 760, 360);
    keyLight.target.position.set(0, 0, 0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.left = -620;
    keyLight.shadow.camera.right = 620;
    keyLight.shadow.camera.top = 520;
    keyLight.shadow.camera.bottom = -520;
    keyLight.shadow.camera.near = 50;
    keyLight.shadow.camera.far = 2200;
    keyLight.shadow.bias = -0.00025;
    keyLight.shadow.radius = 4;
    scene.add(keyLight);
    scene.add(keyLight.target);

    var rimLight = new THREE.DirectionalLight(0x9ed9ff, 0.8);
    rimLight.position.set(380, 560, -340);
    rimLight.target.position.set(0, 0, 0);
    scene.add(rimLight);
    scene.add(rimLight.target);

    var warmPool = new THREE.PointLight(0xffd99c, 950, 1900, 2);
    warmPool.position.set(-180, 400, 80);
    scene.add(warmPool);

    /* ------------------------------------------------------------------ */
    /* 球                                                                  */
    /* ------------------------------------------------------------------ */

    var ballGroup = new THREE.Group();
    scene.add(ballGroup);
    var ballMap = new Map();
    var markerGroup = new THREE.Group();
    scene.add(markerGroup);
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
          g.arc(x, 128, 54, 0, Math.PI * 2);
          g.fillStyle = '#fbf7ed';
          g.fill();
          g.strokeStyle = 'rgba(20,18,15,0.22)';
          g.lineWidth = 3;
          g.stroke();
          g.fillStyle = '#23211e';
          g.font = '700 70px "SF Pro Display", "Segoe UI", Arial, sans-serif';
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
      var mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      ballGroup.add(mesh);

      var shadowMat = new THREE.MeshBasicMaterial({
        map: softShadowTexture,
        transparent: true,
        opacity: 0.62,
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

    function updateBalls(state, radius) {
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
        entry.mesh.visible = Boolean(ball.active);
        entry.shadow.visible = Boolean(ball.active);
        if (ball.active) {
          entry.mesh.position.set(ball.x - CENTER_X, entry.radius, ball.y - CENTER_Z);
          // Let the stripe/number face the camera; subtle roll follows travel.
          entry.mesh.rotation.y = -0.25;
          entry.mesh.rotation.x = ball.y * 0.004;
          entry.shadow.position.set(ball.x - CENTER_X, 3.4, ball.y - CENTER_Z);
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
      camera.updateProjectionMatrix();
    }

    function update(state, options) {
      var opts = options || {};
      if (state.mode !== marks.userData.mode) {
        marks.userData.mode = state.mode;
        updateMarks(state.mode);
      }
      updateBalls(state, opts.ballRadius || 11.5);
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
