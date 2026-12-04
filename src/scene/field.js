// Cancha visual (solo render, la física usa su propia colisión): piso, franjas, líneas, vidrio, hexágonos y arcos.
import * as THREE from 'three';
import { UU_TO_M, FIELD_HALF_X, FIELD_HALF_Y, CEILING_Z, CORNER_CUT, GOAL_HALF_WIDTH, GOAL_HEIGHT, GOAL_DEPTH } from '../config.js';

export function buildField({ scene, textures }) {
  const { loadTex, MAX_ANISO, metalMats } = textures;
  // ---------- cancha (medidas reales del mapa estándar competitivo de Rocket League) ----------
  // Todo esto es SOLO visual -- la física sigue usando los planos simples de RLConst que ya
  // tenía (ver patch en Arena.cpp); esto no cambia ninguna colisión, solo cómo se ve la cancha.
  // Longitud del plano de la esquina (1629.174uu a 45°) -> el recorte a lo largo de cada eje
  // es esa longitud * cos(45°).

  function fieldPoint(x, y) {
    // (x,y) en espacio RocketSim (X=ancho, Y=largo) -> three.js (X, 0, -Y), a escala UU_TO_M.
    return new THREE.Vector2(x * UU_TO_M, -y * UU_TO_M);
  }
  // Rectángulo con las 4 esquinas recortadas a 45°, en el orden en que three.js espera un Shape.
  const fieldShapePts = [
    fieldPoint(FIELD_HALF_X - CORNER_CUT, FIELD_HALF_Y),
    fieldPoint(-(FIELD_HALF_X - CORNER_CUT), FIELD_HALF_Y),
    fieldPoint(-FIELD_HALF_X, FIELD_HALF_Y - CORNER_CUT),
    fieldPoint(-FIELD_HALF_X, -(FIELD_HALF_Y - CORNER_CUT)),
    fieldPoint(-(FIELD_HALF_X - CORNER_CUT), -FIELD_HALF_Y),
    fieldPoint(FIELD_HALF_X - CORNER_CUT, -FIELD_HALF_Y),
    fieldPoint(FIELD_HALF_X, -(FIELD_HALF_Y - CORNER_CUT)),
    fieldPoint(FIELD_HALF_X, FIELD_HALF_Y - CORNER_CUT),
  ];
  const fieldShape = new THREE.Shape(fieldShapePts);
  // Pasto real (color + normal + rugosidad); los UV de la forma son metros, 1 tile = 5 m.
  const grassRep = [0.2, 0.2];
  const floor = new THREE.Mesh(
    new THREE.ShapeGeometry(fieldShape),
    new THREE.MeshStandardMaterial({
      map: loadTex('assets/grass_d.webp', { repeat: grassRep }),
      normalMap: loadTex('assets/grass_n.webp', { srgb: false, repeat: grassRep }),
      roughnessMap: loadTex('assets/grass_r.webp', { srgb: false, repeat: grassRep }),
      color: 0xd8e8c8, roughness: 1, metalness: 0, side: THREE.DoubleSide,
    })
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  // Franjas de corte (claras/oscuras) a lo largo de la cancha: capa negra semitransparente.
  const mowCanvas = document.createElement('canvas'); mowCanvas.width = 2; mowCanvas.height = 2;
  { const g = mowCanvas.getContext('2d'); g.clearRect(0, 0, 2, 2); g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, 1, 2, 1); }
  const mowTex = new THREE.CanvasTexture(mowCanvas);
  mowTex.wrapS = mowTex.wrapT = THREE.RepeatWrapping; mowTex.magFilter = THREE.NearestFilter; mowTex.minFilter = THREE.NearestFilter;
  mowTex.repeat.set(1, 1 / 20);                      // 1 par de franjas cada 20 m (10 m cada una)
  const mow = new THREE.Mesh(new THREE.ShapeGeometry(fieldShape), new THREE.MeshBasicMaterial({
    map: mowTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
  mow.rotation.x = -Math.PI / 2; mow.position.y = 0.004;
  scene.add(mow);
  // Suelo de tierra alrededor (se ve por fuera del estadio y hacia el horizonte).
  const dirtRep = 600 / 10;
  const dirt = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({
    map: loadTex('assets/ground_d.webp', { repeat: [dirtRep, dirtRep] }), color: 0xbfae98, roughness: 1, metalness: 0,
  }));
  dirt.rotation.x = -Math.PI / 2; dirt.position.y = -0.12;
  scene.add(dirt);

  // Líneas de la cancha (borde + línea central), dibujadas encima del piso.
  const fieldOutline = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(
      fieldShapePts.map(p => new THREE.Vector3(p.x, 0.01, p.y))
    ),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 })
  );
  scene.add(fieldOutline);
  const centerLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-FIELD_HALF_X * UU_TO_M, 0.01, 0),
      new THREE.Vector3(FIELD_HALF_X * UU_TO_M, 0.01, 0),
    ]),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 })
  );
  scene.add(centerLine);

  // Paredes laterales y traseras (solo el segmento recto; sin las curvas de esquina/rampa,
  // que aquí no importan porque no son parte de la colisión real usada).
  const wallMat = new THREE.MeshBasicMaterial({
    color: 0x6fa8ff, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false,
    alphaMap: loadTex('assets/glass_streaks.webp', { srgb: false }),
  });
  const H = CEILING_Z * UU_TO_M;
  // Lados largos (paredes en X = ±4096): tramo recto entre las esquinas.
  const sideWallGeo = new THREE.PlaneGeometry((2 * (FIELD_HALF_Y - CORNER_CUT)) * UU_TO_M, H);
  const wallXPos = new THREE.Mesh(sideWallGeo, wallMat);
  wallXPos.position.set(FIELD_HALF_X * UU_TO_M, H / 2, 0);
  wallXPos.rotation.y = Math.PI / 2;
  scene.add(wallXPos);
  const wallXNeg = wallXPos.clone();
  wallXNeg.position.x = -FIELD_HALF_X * UU_TO_M;
  scene.add(wallXNeg);

  // Paredes de fondo (Y = ±5120) con el hueco real del arco (892.755 de semiancho x 642.775 de alto).
  const GW = 892.755, GH = 642.775, BW = FIELD_HALF_X - CORNER_CUT;
  const backShape = new THREE.Shape([
    [-BW, 0], [-GW, 0], [-GW, GH], [GW, GH], [GW, 0], [BW, 0], [BW, CEILING_Z], [-BW, CEILING_Z],
  ].map(([x, y]) => new THREE.Vector2(x * UU_TO_M, y * UU_TO_M)));
  const backWallGeo = new THREE.ShapeGeometry(backShape);
  const wallYPos = new THREE.Mesh(backWallGeo, wallMat);
  wallYPos.position.set(0, 0, -FIELD_HALF_Y * UU_TO_M);
  scene.add(wallYPos);
  const wallYNeg = wallYPos.clone();
  wallYNeg.position.z = FIELD_HALF_Y * UU_TO_M;
  scene.add(wallYNeg);

  // Las 4 esquinas: planos a 45° (los de la colisión), del extremo de una pared al de la otra.
  const cornerLen = Math.hypot(CORNER_CUT, CORNER_CUT) * UU_TO_M;
  [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([sx, sy]) => {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(cornerLen, H), wallMat);
    const mx = sx * (FIELD_HALF_X - CORNER_CUT / 2), my = sy * (FIELD_HALF_Y - CORNER_CUT / 2);
    g.position.set(mx * UU_TO_M, H / 2, -my * UU_TO_M);
    g.rotation.y = (sx * sy > 0) ? -Math.PI / 4 : Math.PI / 4;
    scene.add(g);
  });

  // ---------- Hexágonos en el vidrio (para ver dónde está la pared) ----------
  const HEX_S = 1.6;                                   // lado del hexágono en metros (~138 uu de ancho)
  const hexCanvas = document.createElement('canvas'); hexCanvas.width = hexCanvas.height = 256;
  {
    const g = hexCanvas.getContext('2d');
    g.scale(256 / 3, 256 / Math.sqrt(3));              // 1 tile = 3 x sqrt(3) lados -> hexágonos regulares al repetir
    g.lineWidth = 0.085; g.lineJoin = 'round'; g.strokeStyle = 'rgba(190,230,255,1)';
    const hexAt = (cx, cy) => {
      g.beginPath();
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; const px = cx + Math.cos(a), py = cy + Math.sin(a); k ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.closePath(); g.stroke();
    };
    [[0, 0], [3, 0], [0, Math.sqrt(3)], [3, Math.sqrt(3)], [1.5, Math.sqrt(3) / 2]].forEach(([x, y]) => hexAt(x, y));
  }
  const hexBase = new THREE.CanvasTexture(hexCanvas);
  hexBase.wrapS = hexBase.wrapT = THREE.RepeatWrapping; hexBase.anisotropy = MAX_ANISO;
  function hexMesh(geo, uvInMeters, wM, hM) {
    const t = hexBase.clone(); t.needsUpdate = true;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAX_ANISO;
    if (uvInMeters) t.repeat.set(1 / (3 * HEX_S), 1 / (Math.sqrt(3) * HEX_S));
    else t.repeat.set(wM / (3 * HEX_S), hM / (Math.sqrt(3) * HEX_S));
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      map: t, color: 0x9fd8ff, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide,
    }));
  }
  {
    const lateralLen = 2 * (FIELD_HALF_Y - CORNER_CUT) * UU_TO_M;
    [1, -1].forEach(sx => {
      const m = hexMesh(sideWallGeo, false, lateralLen, H);
      m.position.set(sx * (FIELD_HALF_X * UU_TO_M - 0.03), H / 2, 0); m.rotation.y = Math.PI / 2; scene.add(m);
    });
    [1, -1].forEach(sz => {
      const m = hexMesh(backWallGeo, true);
      m.position.set(0, 0, sz * (FIELD_HALF_Y * UU_TO_M - 0.03)); scene.add(m);
    });
    [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([sx, sy]) => {
      const m = hexMesh(new THREE.PlaneGeometry(cornerLen, H), false, cornerLen, H);
      const mx = sx * (FIELD_HALF_X - CORNER_CUT / 2), my = sy * (FIELD_HALF_Y - CORNER_CUT / 2);
      m.position.set(mx * UU_TO_M, H / 2, -my * UU_TO_M);
      m.rotation.y = (sx * sy > 0) ? -Math.PI / 4 : Math.PI / 4; scene.add(m);
    });
    const ceil = hexMesh(new THREE.ShapeGeometry(fieldShape), true);   // techo (también es colisión)
    ceil.rotation.x = Math.PI / 2; ceil.position.y = H - 0.03; scene.add(ceil);
  }

  // Arcos: marco metálico (postes + travesaño + fondo) con las medidas reales, y red con transparencia.
  const metalDTex = loadTex('assets/metal_d.webp', { repeat: [1, 4] });
  const metalRTex = loadTex('assets/metal_r.webp', { srgb: false, repeat: [1, 4] });
  const metalMTex = loadTex('assets/metal_m.webp', { srgb: false, repeat: [1, 4] });
  function goalMetal(hex) {
    const m = new THREE.MeshStandardMaterial({ map: metalDTex, roughnessMap: metalRTex, metalnessMap: metalMTex, color: hex, roughness: 1, metalness: 1, envMap: textures.skyEnvTex, envMapIntensity: 1.1 });
    metalMats.push(m); return m;
  }
  function netMat(wM, hM) {
    const t = loadTex('assets/net_a.webp', { srgb: false, repeat: [wM / 5, hM / 5] });   // 1 tile = 5 m (el navegador cachea la imagen)
    return new THREE.MeshBasicMaterial({ color: 0xf2f2f2, alphaMap: t, transparent: true, side: THREE.DoubleSide, depthWrite: false, opacity: 0.9 });
  }
  const _up = new THREE.Vector3(0, 1, 0), _bd = new THREE.Vector3();
  function bar(group, p1, p2, mat, r) {
    _bd.subVectors(p2, p1);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, _bd.length(), 8), mat);
    m.position.copy(p1).addScaledVector(_bd, 0.5);
    m.quaternion.setFromUnitVectors(_up, _bd.clone().normalize());
    group.add(m);
  }
  function buildGoal(goalY) {
    const sign = Math.sign(goalY) || 1;
    const gy = -goalY * UU_TO_M;               // línea de gol (three.z)
    const w = GOAL_HALF_WIDTH * UU_TO_M, h = GOAL_HEIGHT * UU_TO_M, d = GOAL_DEPTH * UU_TO_M * sign;
    const g = new THREE.Group();
    const mat = goalMetal(goalY < 0 ? 0xa8c8ff : 0xffc890);   // azul (defiende -Y) / naranja (+Y)
    const V = (x, y, z) => new THREE.Vector3(x, y, z), R = 0.3;
    [-w, w].forEach(x => {
      bar(g, V(x, 0, gy), V(x, h, gy), mat, R);                 // postes frontales
      bar(g, V(x, 0, gy + d), V(x, h, gy + d), mat, R * 0.8);   // postes traseros
      bar(g, V(x, h, gy), V(x, h, gy + d), mat, R * 0.8);       // laterales superiores
      bar(g, V(x, 0, gy), V(x, 0, gy + d), mat, R * 0.8);       // base
    });
    bar(g, V(-w, h, gy), V(w, h, gy), mat, R);                  // travesaño
    bar(g, V(-w, h, gy + d), V(w, h, gy + d), mat, R * 0.8);    // travesaño trasero
    // Red: fondo, techo y laterales
    const back = new THREE.Mesh(new THREE.PlaneGeometry(2 * w, h), netMat(2 * w, h));
    back.position.set(0, h / 2, gy + d); g.add(back);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(2 * w, Math.abs(d)), netMat(2 * w, Math.abs(d)));
    top.rotation.x = Math.PI / 2; top.position.set(0, h, gy + d / 2); g.add(top);
    [-w, w].forEach(x => {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(Math.abs(d), h), netMat(Math.abs(d), h));
      side.rotation.y = Math.PI / 2; side.position.set(x, h / 2, gy + d / 2); g.add(side);
    });
    scene.add(g);
  }
  buildGoal(FIELD_HALF_Y);
  buildGoal(-FIELD_HALF_Y);
}
