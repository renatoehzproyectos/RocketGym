import * as THREE from 'three';
// Keep native HexGlass visible; hide camera-side banners, frames and trim. Other geometry does
// not receive this shader hook. No mesh visibility, shading or lighting changes
// while the chase camera is inside, or during reference/reflection renders.
const state={camera:null,active:false,plane:new THREE.Vector4(),fade:0,last:0};
// Uniformes compartidos: fundido del corte exterior (0..1) y radio de desvanecido cerca de la cámara (metros del mapa).
const fadeU={value:0},NEAR_RADIUS=1.1;
export function setCameraVisibility(camera,plane){
 const now=performance.now(),dt=Math.min(.1,Math.max(0,(now-state.last)/1000));state.last=now;
 state.camera=camera;state.active=Boolean(plane);if(plane)state.plane.copy(plane);
 // Como en Rocket League: lo que tapa el punto ciego se vuelve transparente poco a poco (entra rápido, sale un poco más lento).
 const target=state.active?1:0;state.fade+=(target-state.fade)*Math.min(1,dt*(target?14:8));
 if(Math.abs(target-state.fade)<.004)state.fade=target;fadeU.value=state.fade;
}
export function attachCameraVisibility(root){
 const variants=new Map();
 root.traverse(mesh=>{if(!mesh.isMesh||!mesh.userData.cameraOccluder)return;
  const variant=source=>{
   if(variants.has(source))return variants.get(source);
   const m=source.clone();m.userData={...source.userData};
   // Recovered shaders update shared authored uniform objects in their render
   // callbacks. Keep those objects shared, but isolate the shader program so
   // unrelated meshes using the original material never acquire the cut.
   if(source.uniforms)m.uniforms={...source.uniforms};
   m.onBeforeCompile=source.onBeforeCompile;m.onBeforeRender=source.onBeforeRender;
   m.customProgramCacheKey=source.customProgramCacheKey.bind(source);
   variants.set(source,m);return m;
  };
  mesh.material=Array.isArray(mesh.material)?mesh.material.map(variant):variant(mesh.material);
  for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
   if(material.userData.cameraVisibility||material.userData.recoveredSurface==='hexglass')continue;
   material.userData.cameraVisibility=true;


   const enabled={value:0},nearOn={value:0},plane={value:state.plane};
   const compile=material.onBeforeCompile,render=material.onBeforeRender,key=material.customProgramCacheKey();
   material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.uniforms.chaseExteriorEnabled=enabled;shader.uniforms.chaseExteriorPlane=plane;shader.uniforms.chaseFade=fadeU;shader.uniforms.chaseNearOn=nearOn;shader.uniforms.chaseNearRadius={value:NEAR_RADIUS};
    shader.vertexShader='varying float chaseExteriorDistance;\nvarying vec3 chaseWorldPos;\nuniform float chaseExteriorEnabled;\nuniform vec4 chaseExteriorPlane;\n'+shader.vertexShader.replace(/void\s+main\s*\(\s*\)\s*\{/, '$&\nchaseWorldPos=(modelMatrix*vec4(position,1.0)).xyz;chaseExteriorDistance=chaseExteriorEnabled>0.5?dot(vec4(chaseWorldPos,1.0),chaseExteriorPlane):-1.0;');
    // HexGlass keeps its original translucent material; opaque obstructions are cut.
    // The car and scenery never receive this hook.
    shader.fragmentShader='varying float chaseExteriorDistance;\nvarying vec3 chaseWorldPos;\nuniform float chaseFade;\nuniform float chaseNearOn;\nuniform float chaseNearRadius;\n'+shader.fragmentShader.replace(/}\s*$/,`
 // Transparencia punteada (dither): funciona con materiales opacos y sin ordenar. Fuera del plano de corte se desvanece según la distancia al plano;
 // cerca de la cámara (postes/redes pegados al lente) también, aunque no haya corte.
 float ghost=chaseFade*smoothstep(0.0,0.5,chaseExteriorDistance);
 ghost=max(ghost,chaseNearOn*(1.0-smoothstep(chaseNearRadius*0.45,chaseNearRadius,distance(chaseWorldPos,cameraPosition))));
 float chaseNoise=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))));
 if(ghost>chaseNoise) discard;
}`);
   };
   material.onBeforeRender=function(renderer,scene,camera,...args){const mine=camera===state.camera;enabled.value=mine&&(state.active||state.fade>0)?1:0;nearOn.value=mine?1:0;render.call(this,renderer,scene,camera,...args);};
   material.customProgramCacheKey=()=>key+'|chase-exterior-v4';material.needsUpdate=true;
  }
 });
}


