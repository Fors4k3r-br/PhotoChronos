import { readPhotoMetadata, writePhotoDate } from './metadata/engine.js';
const $=s=>document.querySelector(s);
const state={items:[],preview:[],dragId:null};
const allowed=new Set(['jpg','jpeg','png','heic','heif','tif','tiff','webp']);
const ext=n=>(n.split('.').pop()||'').toLowerCase();
const dateText=d=>d?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'}).format(d):'Data não identificada';
function status(t){$('#status').textContent=t}
function render(){
 const g=$('#gallery');g.replaceChildren();
 $('#count').textContent=`${state.items.length} fotografia(s)`;
 if(!state.items.length){g.innerHTML='<div class="empty">Adicione fotografias para começar.</div>';return}
 for(const item of state.items){
  const card=document.createElement('article');card.className='photo';card.draggable=true;card.dataset.id=item.id;
  const top=document.createElement('div');top.className='photo-top photo-info';
  const check=document.createElement('input');check.type='checkbox';check.checked=item.selected;check.setAttribute('aria-label','Selecionar '+item.file.name);check.onchange=()=>item.selected=check.checked;
  const order=document.createElement('span');order.className='muted';order.textContent='#'+(state.items.indexOf(item)+1);top.append(check,order);
  if(item.url){const img=document.createElement('img');img.src=item.url;img.alt=item.file.name;card.append(img)}
  else{const no=document.createElement('div');no.className='no-preview';no.textContent='Prévia indisponível';card.append(no)}
  const info=document.createElement('div');info.className='photo-info';
  const name=document.createElement('div');name.className='photo-name';name.textContent=item.file.name;
  const meta=document.createElement('div');meta.className='photo-date';meta.textContent=`${item.format.toUpperCase()} · ${item.metadataDate||'Data EXIF não encontrada'}${item.metadataError?' · leitura parcial':''}`;
  info.append(top,name,meta);card.append(info);
  card.addEventListener('dragstart',()=>{state.dragId=item.id;card.classList.add('dragging')});
  card.addEventListener('dragend',()=>card.classList.remove('dragging'));
  card.addEventListener('dragover',e=>e.preventDefault());
  card.addEventListener('drop',e=>{e.preventDefault();const from=state.items.findIndex(x=>x.id===state.dragId),to=state.items.findIndex(x=>x.id===item.id);if(from<0||to<0||from===to)return;const [m]=state.items.splice(from,1);state.items.splice(to,0,m);$('#sort').value='manual';render();});
  g.append(card);
 }
}
async function addFiles(files){
 for(const file of files){const format=ext(file.name);if(!allowed.has(format)){status(`Formato não suportado: ${file.name}`);continue}
 if(state.items.some(x=>x.file.name===file.name&&x.file.size===file.size&&x.file.lastModified===file.lastModified))continue;
 const id=crypto.randomUUID();let url=null;
 if(file.type.startsWith('image/')&&!['image/heic','image/heif','image/tiff'].includes(file.type))url=URL.createObjectURL(file);
 const item={id,file,format,url,selected:false,metadataDate:null,metadataError:null};state.items.push(item);
  render();status(`Lendo metadados: ${file.name}`);
  try{const meta=await readPhotoMetadata(file);item.metadataDate=meta.date;}catch(err){item.metadataError=err.message;}
 }
 render();state.preview=[];$('#preview').textContent='Calcule novamente a sequência após alterar a lista.';$('#exportBtn').disabled=true;
}
$('#files').addEventListener('change',e=>{addFiles([...e.target.files]);e.target.value=''});
$('#handleFilesBtn').onclick=async()=>{if(!('showOpenFilePicker'in window)){status('Este navegador não oferece seleção com permissão de escrita. Use Adicionar fotografias e exporte cópias.');return}try{const handles=await window.showOpenFilePicker({multiple:true,types:[{description:'Fotografias',accept:{'image/jpeg':['.jpg','.jpeg'],'image/png':['.png'],'image/heic':['.heic','.heif'],'image/tiff':['.tif','.tiff'],'image/webp':['.webp']}}]});for(const handle of handles){const file=await handle.getFile();await addFiles([file]);const item=state.items.find(x=>x.file.name===file.name&&x.file.size===file.size&&x.file.lastModified===file.lastModified);if(item)item.handle=handle;}status(`${handles.length} arquivo(s) selecionado(s) com permissão de escrita.`)}catch(err){if(err.name!=='AbortError')status(`Não foi possível selecionar os arquivos: ${err.message}`)}};
$('#clearBtn').onclick=()=>{state.items.forEach(x=>x.url&&URL.revokeObjectURL(x.url));state.items=[];state.preview=[];render();$('#preview').textContent='Aguardando cálculo.';$('#exportBtn').disabled=true;status('Lista limpa.')};
$('#selectAll').onchange=e=>{state.items.forEach(x=>x.selected=e.target.checked);render()};
$('#sort').onchange=e=>{const v=e.target.value;if(v==='name-asc')state.items.sort((a,b)=>a.file.name.localeCompare(b.file.name,'pt-BR',{numeric:true}));if(v==='name-desc')state.items.sort((a,b)=>b.file.name.localeCompare(a.file.name,'pt-BR',{numeric:true}));if(v==='date-asc')state.items.sort((a,b)=>(a.metadataDate||'').localeCompare(b.metadataDate||''));if(v==='date-desc')state.items.sort((a,b)=>(b.metadataDate||'').localeCompare(a.metadataDate||''));render()};
$('#previewBtn').onclick=()=>{
 if(!state.items.length){status('Adicione fotografias primeiro.');return}
 const d=$('#startDate').value,t=$('#startTime').value,mins=Number($('#interval').value);
 if(!d||!t||!Number.isFinite(mins)||mins<0){status('Informe data, hora e intervalo válidos.');return}
 const start=new Date(`${d}T${t}:00`);if(Number.isNaN(start.getTime())){status('Data ou hora inválida.');return}
 state.preview=state.items.map((item,i)=>({id:item.id,date:new Date(start.getTime()+i*mins*60000)}));
 const p=$('#preview');p.replaceChildren();
 state.preview.forEach((v,i)=>{const row=document.createElement('div');row.className='preview-row';const a=document.createElement('span');a.textContent=`${i+1}. ${state.items[i].file.name}`;const b=document.createElement('strong');b.textContent=dateText(v.date);row.append(a,b);p.append(row)});
 $('#exportBtn').disabled=false;status('Sequência calculada. As datas serão gravadas nos metadados das cópias durante a exportação.');
};
async function downloadCopy(item,date){
 const result=await writePhotoDate(item.file,date);
 const url=URL.createObjectURL(result.file);const a=document.createElement('a');a.href=url;a.download=item.file.name.replace(/(\.[^.]+)$/,'_datada$1');a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
 return result;
}
$('#exportBtn').onclick=async()=>{
 if(!state.preview.length)return;
 const mode=document.querySelector('input[name=mode]:checked').value;
 if(mode==='replace'){const missing=state.items.filter(x=>!x.handle);if(missing.length){status(`Substituição cancelada: ${missing.length} arquivo(s) não foram selecionados com permissão de escrita. Use 'Selecionar com permissão de escrita' para todos os arquivos.`);return}if(!confirm(`ATENÇÃO: ${state.items.length} arquivo(s) original(is) serão substituídos. Cada original será mantido temporariamente em memória para permitir restauração em caso de falha. Deseja continuar?`))return;let ok=0,errors=[];for(let i=0;i<state.items.length;i++){const item=state.items[i];let backup=null;try{if(item.handle.queryPermission&&await item.handle.queryPermission({mode:'readwrite'})!=='granted'){const permission=await item.handle.requestPermission({mode:'readwrite'});if(permission!=='granted')throw new Error('Permissão de escrita não concedida.')}backup=await item.file.arrayBuffer();const result=await writePhotoDate(item.file,state.preview[i].date);const writable=await item.handle.createWritable();await writable.write(result.file);await writable.close();const reread=await item.handle.getFile();const check=await readPhotoMetadata(reread);const expected=state.preview[i].date;const expectedPrefix=`${expected.getFullYear()}:${String(expected.getMonth()+1).padStart(2,'0')}:${String(expected.getDate()).padStart(2,'0')} ${String(expected.getHours()).padStart(2,'0')}:${String(expected.getMinutes()).padStart(2,'0')}`;if(!check.date||!String(check.date).startsWith(expectedPrefix))throw new Error('A verificação após substituição não confirmou a data.');item.file=reread;item.metadataDate=check.date;ok++;}catch(err){try{if(backup){const rollback=await item.handle.createWritable();await rollback.write(backup);await rollback.close();}}catch(rollbackErr){errors.push(`${item.file.name}: FALHA CRÍTICA: ${err.message}; restauração também falhou: ${rollbackErr.message}`);continue}errors.push(`${item.file.name}: ${err.message} (original restaurado)`)}status(`Substituições verificadas ${ok}/${state.items.length}…`)}render();status(`Substituição concluída: ${ok} arquivo(s) verificado(s); ${errors.length} erro(s). ${errors.slice(0,3).join(' | ')}`);return}
 if(!confirm(`Serão criadas ${state.items.length} cópias com as datas EXIF/XMP calculadas e verificadas. Deseja continuar?`))return;
 let ok=0,errors=[];for(let i=0;i<state.items.length;i++){try{await downloadCopy(state.items[i],state.preview[i].date);ok++;status(`Processadas ${ok}/${state.items.length}…`)}catch(err){errors.push(`${state.items[i].file.name}: ${err.message}`)}}
 status(`Concluído: ${ok} cópia(s) gravada(s) e verificadas; ${errors.length} erro(s). ${errors.slice(0,3).join(' | ')}`);
};
$('#themeBtn').onclick=()=>document.body.classList.toggle('dark');
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}service-worker.js`, { scope: import.meta.env.BASE_URL })
      .catch(err => status(`Aplicação disponível, mas o modo offline não foi ativado: ${err.message}`));
  });
}
render();