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

// A retomada seleciona apenas os itens limitados pela cota e mantém os sucessos.
const { outcome, classifyResults, outcomeLabel, resultDiagnostic, retryLabel, quotaText } = await import('../src/js/exportResults.js');
const batch = Array.from({length:10}, (_, i) => ({
  item: {id: 'id-' + i, file: {name:'foto' + i + '.jpg'}}, date: i, output: {name:'copia-' + i}
}));
const rows = [];
const writes = [];
const state = { retryIds:null, gpsReplaceExcludedIds:new Set() };
const context = {
  state, getNamedExportPairs:()=>batch, destinationHandle:{name:'073'}, exportCancelRequested:false,
  formatDate:String, formatExifDate:String, saveProgress:{set(){}}, toast:()=>{},
  saveCopyToDirectory:async (item,date,output)=>{
    writes.push([item.id,date,output.name]);
    return {savedAs:output.name,confirmed:date};
  }
};
const copies = runInNewContext(extract('upsertExportResult')+'\nasync '+extract('exportCopies')+'\nexportCopies', context);
await copies(rows,8,null);
assert.equal(classifyResults(rows).saved.length,8);
assert.equal(classifyResults(rows).pending.length,2);
assert.equal(classifyResults(rows).error.length,0);
assert.equal(outcomeLabel(rows[8]),'Pendente por falta de créditos');
assert.equal(retryLabel('copy',2),'Salvar 2 cópias pendentes');
assert.equal(retryLabel('replace',1),'Substituir 1 original pendente');
assert.match(quotaText({remainingPhotos:8,dailyLimit:10},10),/2 ficarão pendentes/);
assert.equal(quotaText({unlimited:true},10),'Processamento ilimitado');
const mixed = [...rows,{id:'a',protectedGps:true},{id:'b',outcome:'cancelled'},{id:'c',error:'erro real'},{id:'d',outcome:'interrupted'}];
const report = resultDiagnostic(mixed);
assert.deepEqual(report.counts,{saved:8,pending:2,cancelled:1,protected:1,error:1,interrupted:1});
assert.equal(JSON.stringify(report).includes('foto0.jpg'),false);
state.results={list:mixed};
let attempts=0;
const resume = runInNewContext('async '+extract('resumePending')+'\nresumePending',{
  state, outcome, preparingExport:false, startExport:async()=>{
    assert.deepEqual(Array.from(state.retryIds),['id-8','id-9']);
    if (++attempts===1) return;
    await copies(state.retryBaseResults,2,null);
    state.results={list:state.retryBaseResults};
  }
});
await resume();
assert.equal(state.retryIds,null);
assert.equal(state.results.list,mixed);
await resume();
assert.deepEqual(writes,batch.map(({item,date,output})=>[item.id,date,output.name]));
assert.equal(classifyResults(state.results.list).saved.length,10);
assert.equal(classifyResults(state.results.list).error.length,1);
assert.equal(classifyResults(state.results.list).pending.length,0);
console.log('OK: 8 + 2 sem duplicação, retomada após recusa, lote misto e diagnóstico sem nomes.');
