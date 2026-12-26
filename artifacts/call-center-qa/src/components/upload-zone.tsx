import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getListRecordingsQueryKey, uploadRecording } from '@workspace/api-client-react';
import { CloudUpload } from 'lucide-react';
import { bi, errorText, serverText, t, type Lang } from '@/components/shared';

export function UploadZone({lang,notify,added}:{lang:Lang;notify:(s:string)=>void;added?:string}) {
  const ref=useRef<HTMLInputElement>(null);const [dragging,setDragging]=useState(false);
  const queryClient=useQueryClient();const refresh=()=>queryClient.invalidateQueries({queryKey:getListRecordingsQueryKey()});
  const upload=async(files:FileList|null)=>{if(!files)return;for(const file of Array.from(files)){if(!/\.(wav|mp3|m4a)$/i.test(file.name)){notify(t('dropError',lang));continue;}try{await uploadRecording({file});notify(added??t('uploadSuccess',lang));}catch(err){notify(serverText(errorText(err,bi(lang,'The upload failed. Please try again.','فشل الرفع. يرجى المحاولة مرة أخرى.')),lang));}await refresh();}};
  const onDrop=(e:DragEvent<HTMLDivElement>)=>{e.preventDefault();setDragging(false);void upload(e.dataTransfer.files);};
  return <div className={`upload-zone ${dragging?'dragging':''}`} onClick={()=>ref.current?.click()} onDragOver={e=>{e.preventDefault();setDragging(true)}} onDragLeave={()=>setDragging(false)} onDrop={onDrop} data-testid="dropzone-audio"><input ref={ref} type="file" accept=".wav,.mp3,.m4a,audio/wav,audio/mpeg,audio/mp4" multiple hidden onChange={(e:ChangeEvent<HTMLInputElement>)=>{const input=e.target;void upload(input.files).finally(()=>{input.value='';});}} data-testid="input-audio-files"/><div className="upload-icon"><CloudUpload/></div><strong>{t('dragDrop',lang)}</strong><p>{t('orBrowse',lang)}</p><small>{t('formats',lang)}</small></div>;
}
