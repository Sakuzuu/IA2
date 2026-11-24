(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.StudyFlowDiagnosticPhotos=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 async function preparePhoto(file,win=window){
  if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Usa una foto JPG, PNG o WEBP.');
  if(file.size>12000000)throw new Error('La foto supera 12 MB. Elige una imagen más pequeña.');
  const url=win.URL.createObjectURL(file),image=new win.Image();
  try {
   await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('No se pudo abrir la foto. Prueba con otra imagen.'));image.src=url;});
   if(image.naturalWidth<160||image.naturalHeight<160)throw new Error('La foto es demasiado pequeña para leer tus pasos.');
   const scale=Math.min(1,1800/Math.max(image.naturalWidth,image.naturalHeight)),canvas=win.document.createElement('canvas');
   canvas.width=Math.round(image.naturalWidth*scale);canvas.height=Math.round(image.naturalHeight*scale);
   const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Este navegador no puede preparar fotos. Prueba con otro navegador.');
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
   for(const quality of [.85,.72,.6,.48]){const data=canvas.toDataURL('image/jpeg',quality);if(data.length<=290000)return data;}
   throw new Error('La foto tiene demasiado detalle. Recorta solo el ejercicio y tus pasos para volver a subirla.');
  }finally{win.URL.revokeObjectURL(url);}
 }
 return {preparePhoto};
});
