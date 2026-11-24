import {ApiError} from './diagnostic-ai.mjs';
export function validatePhotos(photos=[]) {
 if(!Array.isArray(photos)||photos.length>10)throw new ApiError(400,'INVALID_PHOTOS','Puedes adjuntar hasta 10 fotos de tus procedimientos.');
 let total=0;
 for(const photo of photos) {
  if(!photo||Object.keys(photo).some(k=>!['question_id','data_url'].includes(k))||typeof photo.question_id!=='string'||!/^[a-z0-9]{2,32}$/i.test(photo.question_id)||typeof photo.data_url!=='string')throw new ApiError(400,'INVALID_PHOTOS','La foto no corresponde a un ejercicio válido.');
  total+=photo.data_url.length;
  if(photo.data_url.length>400000||total>3400000)throw new ApiError(413,'PHOTOS_TOO_LARGE','Las fotos son demasiado grandes. Adjunta imágenes más pequeñas.');
  const match=photo.data_url.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if(!match)throw new ApiError(400,'INVALID_PHOTOS','Usa fotos JPG, PNG o WEBP.');
  const bytes=Buffer.from(match[2],'base64');
  const valid=match[1]==='jpeg'?bytes.subarray(0,3).toString('hex')==='ffd8ff':match[1]==='png'?bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a':bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';
  if(!valid||bytes.length<24||bytes.toString('base64').replace(/=+$/,'')!==match[2].replace(/=+$/,''))throw new ApiError(400,'INVALID_PHOTOS','El archivo no parece una foto válida. Vuelve a adjuntarlo.');
 }
 return photos;
}
