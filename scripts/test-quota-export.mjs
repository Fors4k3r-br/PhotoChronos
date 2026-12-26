// Exercita os dois laços reais de exportação com arquivos e transporte simulados.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
const source = readFileSync(new URL('../src/app.js', import.meta.url),'utf8');
const extract = name => {
  const start = source.indexOf('function ' + name + '(');
  assert.ok(start > 0);
  return source.slice(start, source.indexOf('\n}', start) + 2);
};
for (const name of ['exportCopies','exportReplace']) {
  for (const scenario of ['success','denied','failed','cancel','lost','pro','web']) {
    const results = [], actions = [];
    const item = { file: {name:'photo.jpg'}, id: 1, handle:{} };
    const pairs = [{item, date:1, output:{}}];
    const context = {
      state:{ gpsReplaceExcludedIds: new Set() }, exportCancelRequested:false,
      getPreserveLastModified:()=>false, getNamedExportPairs:()=>pairs, getOrderedExportPairs:()=>pairs,
      getBackup:async()=>({bytes:item.file}), matchesFileBytes:async()=>true,
      savePendingBackup:async()=>{}, deleteBackup:async()=>{}, markBackupCommitted:async()=>{},
      releaseThumbnail:()=>{}, toast:()=>{}, saveProgress:{set(){}}, destinationHandle:{},
      formatDate:String, formatExifDate:String, confirmsDate:()=>true,
      readPhotoMetadata:async()=>({date:1}), resolveReadableSourceFile:async()=>item.file,
      ensureWritablePermission:async()=>scenario!=='failed', writePhotoDate:async()=>({file:item.file}),
      overwriteTargetFile:async()=>{ actions.push('write'); return item.file; },
      saveCopyToDirectory:async()=>{
        if (scenario==='failed') throw new Error('Sem permissão');
        actions.push('write');
        return {savedAs:item.file.name,confirmed:1};
      }
    };
    const quota = {
      async reserve() {
        actions.push('reserve');
        if (scenario==='cancel') context.exportCancelRequested=true;
        if (scenario==='denied') throw new Error('Sem saldo');
        return scenario==='pro'?null:'id';
      },
      async finish(id,ok) {
        assert.equal(id,'id');
        actions.push(ok?'commit':'cancel');
        if (scenario==='lost') throw new Error('Offline');
      }
    };
    const run = runInNewContext(extract('upsertExportResult')+'\nasync '+extract(name)+'\n'+name, context);
    await run(results,1,scenario==='web'?null:quota);
    assert.equal(results[0].ok, ['success','lost','pro','web'].includes(scenario));
    const expected = { success:['reserve','write','commit'], lost:['reserve','write','commit'],
      denied:['reserve'], failed:['reserve','cancel'], cancel:['reserve','cancel'],
      pro:['reserve','write'], web:['write'] };
    assert.deepEqual(actions,expected[scenario]);
  }
}
console.log('OK: cópia e substituição, falha, recusa, cancelamento, Pro, Web e confirmação pendente.');
