import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import worker from '../dist/server/index.js';

const origin='https://garage.example';
const vin='1ABCDEF2345678901';
const rows=[
  {title:'2019 Mazda CX-5 (white)',card:'VIN '+vin+'\n81,000 miles on November 27, 2025',id:'white'},
  {title:'2019 Mazda CX-5 (blue)',card:'VIN 1ABCDEF2345678902',id:'blue'}
];
const files=new Map();
let rejectWrite=false;
const env={OPENAI_API_KEY:'placeholder',BUCKET:{
  get:key=>files.get(key),
  delete:key=>files.delete(key),
  async put(key,value,opts){
    if(rejectWrite&&key==='maintenance-journal-v1')return null;
    const body=await new Response(value).arrayBuffer();
    const saved={body,etag:crypto.randomUUID(),json:()=>new Response(body).json(),customMetadata:opts?.customMetadata};
    files.set(key,saved);
    return saved;
  }
}};
await env.BUCKET.put('inventory',JSON.stringify(rows));
const request=(path,body,headers={})=>worker.fetch(new Request(origin+path,{
  method:body?'POST':'GET',headers:{origin,'oai-authenticated-user-id':'test',...headers},body
}),env);
const pdf=Buffer.from('%PDF-synthetic');
const png=Buffer.from('89504e470d0a1a0a','hex');
const digest=b=>createHash('sha256').update(b).digest('hex');
function form(bytes,entry){
  const data=new FormData();
  data.append('document',new Blob([bytes]),'example');
  if(entry)data.append('entry',JSON.stringify(entry));
  return data;
}
const draft={estimateSection:'present',vehicle:'2019 Mazda CX-5',vin,shop:'Test Auto',invoice:'A-123',date:'2025-12-01',miles:82500,
  paidCents:12495,invoicedCents:12495,paymentEvidence:'Paid by card $124.95',completed:['Tires rotated'],deferred:[{task:'Check brakes',due:'2026-02-10'}],warnings:''};
const calls=[],audits=[];
let audit={subtotalCents:null,lines:[],warnings:''};
let result={status:'completed',model:'gpt-4.1-mini-2025-04-14',usage:{input_tokens:10385,output_tokens:259,input_tokens_details:{cached_tokens:0}},output:[{content:[{type:'output_text',text:JSON.stringify(draft)}]}]};
globalThis.fetch=async (url,options)=>{
  if(JSON.parse(options.body).text.format.name==='repair_audit'){
    audits.push(JSON.parse(options.body));
    if(!audit)return new Response(null,{status:503});
    return Response.json({status:'completed',model:'gpt-4.1-mini',usage:{input_tokens:1000,output_tokens:100,input_tokens_details:{cached_tokens:500}},
      output:[{content:[{type:'output_text',text:JSON.stringify(audit)}]}]});
  }
  calls.push({url,options});
  return Response.json(result);
};
const scan=(bytes,headers)=>request('/scan',form(bytes),headers);
assert.equal((await scan(pdf,{origin:'https://other.example'})).status,403);
assert.equal((await scan(pdf,{'oai-authenticated-user-id':''})).status,403);
assert.equal((await scan(Buffer.from('invalid'))).status,415);
env.OPENAI_API_KEY='';
assert.equal((await scan(pdf)).status,503);
env.OPENAI_API_KEY='placeholder';
assert.equal(calls.length,0);
const scanResult=await (await scan(pdf)).json();
assert.deepEqual(scanResult.draft,draft);
assert.equal(scanResult.extractionCost,0.0045684);
assert.equal(scanResult.cost,0.0049784);
assert.equal(scanResult.verificationCost,0.00041);
assert.ok(scanResult.check.failed,'A detected estimate with no verified rows needs review');
assert.equal(audits.length,1);
assert.equal(audits[0].store,false);
assert.equal(audits[0].input[0].content.length,1);
assert.ok(!JSON.stringify(audits[0]).includes(vin));
assert.equal(scanResult.hash,digest(pdf));
assert.equal(files.size,1);
const body=JSON.parse(calls[0].options.body);
assert.equal(calls[0].url,'https://api.openai.com/v1/responses');
assert.equal(body.store,false);
assert.ok(body.text.format.schema.properties.pages.items.properties.completed);
const html=await (await request('/')).text();
const ids=[...html.split('<script>')[0].matchAll(/ id="([^"]+)"/g)].map(x=>x[1]);
assert.equal(ids.filter(id=>id==='usage').length,1);
assert.equal(ids.filter(id=>id==='scanPrice').length,1);
assert.equal(body.text.format.strict,true);
assert.equal(body.input[0].content[0].file_data,'data:application/pdf;base64,'+pdf.toString('base64'));
assert.ok(!calls[0].options.body.includes(vin));
assert.equal((await scan(png)).status,200);
assert.ok(JSON.parse(calls[1].options.body).input[0].content[0].image_url.startsWith('data:image/png;base64,'));
const entry={key:'white',date:draft.date,miles:draft.miles,note:'Tires rotated',id:crypto.randomUUID(),
  receipt:{...draft,historyOnly:false,hash:scanResult.hash,completed:'Tires rotated'}};
const save=(data,bytes=pdf)=>request('/journal',form(bytes,data));
assert.equal((await save({...entry,key:'blue'})).status,422);
assert.equal((await save(entry,png)).status,422);
assert.equal((await save({...entry,receipt:{...entry.receipt,paidCents:-1}})).status,422);
rejectWrite=true;
assert.equal((await save(entry)).status,409);
assert.equal(files.size,1);
rejectWrite=false;
assert.equal((await save(entry)).status,204);
assert.equal((await save(entry)).status,200);
assert.equal((await save({...entry,id:crypto.randomUUID()})).status,409);
assert.equal((await scan(pdf)).status,409);
assert.equal(calls.length,2);
assert.equal((await scan(png)).status,409);
// Replay the hosted scanner's combined header through the real review and duplicate checks.
async function scanHeader(shop,invoice=''){
  const header={...draft,estimateSection:'absent',shop,invoice};
  result.output[0].content[0].text=JSON.stringify(header);
  return scan(png);
}
for(const [shop,invoice,provider,number] of [
  ['Sample Auto Invoice TEST-628','','Sample Auto','TEST-628'],
  ['Route 66 Garage | Invoice No. 000123','','Route 66 Garage','000123'],
  ['A1 Auto - INV# AB/42','','A1 Auto','AB/42'],
  ['Service 24\nInvoice Number: X-99','X-99','Service 24','X-99'],
  ['Route 66 Auto #12','','Route 66 Auto #12',''],
  ['Shop 123','0042','Shop 123','0042'],
  ['Garage Invoice Date 2026-12-18','','Garage Invoice Date 2026-12-18',''],
  ['Shop 8 Estimate #0042','','Shop 8 Estimate #0042','']
]){
  const {draft:review}=await (await scanHeader(shop,invoice)).json();
  assert.deepEqual([review.shop,review.invoice],[provider,number]);
}
const conflictHeader=(await (await scanHeader('Shop Invoice 123','456')).json()).draft;
assert.equal(conflictHeader.invoice,'456');
assert.match(conflictHeader.warnings,/invoice number/i);
assert.equal((await scanHeader('Test Auto Invoice A-123')).status,409);
console.log('Invoice header separation, numbered shops, conflicts and duplicate checks passed.');
const other={...entry,id:crypto.randomUUID(),receipt:{...entry.receipt,hash:digest(png),invoice:'a123'}};
assert.equal((await save(other,png)).status,409);
other.receipt.invoice='A124';
assert.equal((await save(other,png)).status,204);
const journal=await (await request('/journal')).json();
assert.equal(journal.length,3);
assert.equal(journal[0].receipt.paidCents,12495);
assert.equal(journal[1].sourceId,journal[0].id);
assert.equal(journal[1].date,'2026-02-10');
assert.deepEqual(Buffer.from(await (await request('/records/'+journal[0].attachment.id)).arrayBuffer()),pdf);
result={status:'incomplete',output:[]};
assert.equal((await scan(Buffer.from('%PDF-other'))).status,502);
const script=(await (await request('/')).text()).split('<script>')[1].split('</script>')[0];
const helpers=new Function('document','inventory','journal',script.slice(0,script.indexOf('function planReminder('))+
  '\nrows=inventory;events=journal;return {miles,readingDecision,matchReceipt,tasks,suggestion,day,atTarget,costLabel}')({getElementById:()=>({})},rows,[]);
assert.equal(helpers.suggestion({priority:'urgent'},200)[0],helpers.day());
assert.equal(helpers.suggestion({priority:'soon'},200)[0],helpers.day(7));
assert.equal(helpers.suggestion({interval:'Every 12 months'},200)[0],helpers.day(14));
assert.equal(helpers.suggestion({targetMiles:200},200)[0],helpers.day());
assert.equal(helpers.suggestion({targetMiles:300},200)[0],helpers.day(30));
assert.equal(helpers.suggestion({due:'2027-04-01'},200)[0],'2027-04-01');
assert.ok(helpers.costLabel(scanResult.extractionCost).includes('0.0045684'));
new Function(script);
assert.equal(helpers.matchReceipt(draft),'white');
assert.equal(helpers.matchReceipt({...draft,vin:''}),'');
assert.equal(helpers.miles(rows[0]),81000);
assert.match(helpers.readingDecision(rows[0],'2025-11-25',90000),/not newer/);
assert.match(helpers.readingDecision(rows[0],'2025-12-02',50000),/Lower/);
assert.equal(helpers.readingDecision(rows[0],'2025-12-01',82500),'');
const history=[entry,{...entry,date:'2025-11-25',miles:88000},{...entry,date:'2025-12-10',miles:79000,receipt:{completed:''},note:'Deferred: Tires rotated'}];
const calc=new Function('document','inventory','journal',script.slice(0,script.indexOf('function planReminder('))+
  '\nrows=inventory;events=journal;return {miles,tasks}')({getElementById:()=>({})},rows,history);
assert.equal(calc.miles(rows[0]),82500);
assert.ok(calc.tasks(rows[0])[0][1].includes((87500).toLocaleString()));
console.log('Receipt import, duplicate, reminder, API contract and mileage checks passed offline.');

const update=data=>request('/journal',JSON.stringify(data),{'content-type':'application/json'});
const remove={key:entry.key,id:crypto.randomUUID(),action:'deleteRecord',recordId:entry.id,previous:null,
  confirmed:true,note:'Service record change',miles:null};
assert.equal((await update({...remove,confirmed:false})).status,422);
assert.equal((await update({...remove,key:'blue'})).status,422);
assert.equal((await update({...remove,recordId:journal[1].id})).status,422);
const edit={...journal[1],id:crypto.randomUUID(),previous:journal[1].id,date:'2026-02-15'};
assert.equal((await update(edit)).status,204);
assert.equal((await update(remove)).status,204);
assert.equal((await update(remove)).status,200);
assert.equal((await update({...remove,id:crypto.randomUUID()})).status,412);
assert.equal((await update({...edit,id:crypto.randomUUID(),previous:edit.id})).status,412);
const visible=async()=>new Function('document','data',script.slice(0,script.indexOf('function showHistory('))+
  '\nreturn applyRecordChanges(data)')({},await (await request('/journal')).json());
assert.ok(!(await visible()).some(x=>x.id===entry.id||x.ref===journal[1].id));
assert.deepEqual(Buffer.from(await (await request('/records/'+journal[0].attachment.id)).arrayBuffer()),pdf);
const restore={...remove,id:crypto.randomUUID(),previous:remove.id,action:'restoreRecord'};
assert.equal((await update(restore)).status,204);
assert.ok((await visible()).some(x=>x.id===edit.id));
assert.ok((await visible()).some(x=>x.id===entry.id));
assert.equal((await update({...remove,id:crypto.randomUUID(),previous:restore.id})).status,204);
const manual={id:crypto.randomUUID(),key:'blue',date:'2025-12-01',note:'Test receipt',miles:null};
assert.equal((await save(manual)).status,204);
assert.equal((await save({...manual,id:crypto.randomUUID(),key:'white'})).status,409);
const changes=await (await request('/journal')).json();
const last=changes.findLast(e=>e.action==='deleteRecord');
assert.equal((await update({...restore,id:crypto.randomUUID(),previous:last.id})).status,409);
console.log('Deletion, edited reminders, restore, refiling and duplicate protection passed.');

// Upgrade a saved manual attachment. Reuse the original ID, file and download path.
const saved=changes.find(e=>e.id===manual.id);
const scanSaved=async id=>{
  const body=new FormData();
  body.append('existingId',id);
  return request('/scan',body);
};
const nextDraft={...draft,invoice:'A-125',paymentEvidence:'Total due $124.95',pages:[{completed:['Inspection']},{completed:['Inspection','Hardware replaced']}],milesOut:82503,deferred:[{task:'Check belts',due:'2027-04-01',estimateCents:15001,priority:'soon',reason:'Wear',interval:'Annual',targetMiles:84500}]};
result={status:'completed',model:'gpt-4.1-mini',usage:{input_tokens:1000,output_tokens:100,input_tokens_details:{cached_tokens:500}},output:[{content:[{type:'output_text',text:JSON.stringify(nextDraft)}]}]};
// Synthetic service pages exercise contradictory estimates without uploading a real receipt.
const originalOutput=result.output;
const mixed={...nextDraft,pages:[
  {completed:['Performed multi-point vehicle inspection','Oil and filter change'],recommendations:[]},
  {completed:['Replaced engine oil, oil filter, and drain plug with OEM drain plug','Conducted multi-point vehicle inspection',
    'Acknowledged customer declined services: tires','Rotated tires'],recommendations:['Mount and balance 4 tires']}
],deferred:[
  {task:'Replace aftermarket oil drain plug with OEM drain plug',reason:'Aftermarket drain plug replaced during oil change',due:''},
  {task:'Replace tires',estimateCents:10900,reason:'Worn tread',due:''},
  {task:'Investigate leak',reason:'Risk of major damage',priority:'soon',due:''}
]};
result.output=[{content:[{type:'output_text',text:JSON.stringify(mixed)}]}];
const checked=(await (await scanSaved(saved.id)).json()).draft;
assert.equal(checked.completed.length,3);
assert.ok(checked.completed.includes('Tires rotated'));
assert.equal(checked.deferred.length,2);
assert.match(checked.warnings,/Mount and balance 4 tires/);
assert.equal(checked.deferred[0].task,'Replace tires');
assert.equal(checked.deferred[0].estimateCents,10900);
assert.equal(checked.deferred[1].priority,'urgent');
assert.match(checked.warnings,/Drain plug/);
const quote=(task,estimateCents,completedEvidence='')=>({
  page:2,task,estimateCents,completedEvidence,reason:'',due:'',priority:'routine',targetMiles:null,interval:''
});
audit={estimateHeading:"Repair Estimate",lines:[quote('Investigate leak',8500),quote('Mount and balance four tires',10900),
  quote('Replace drain plug',500),quote('Replace worn belt',6300)],subtotalCents:26200,warnings:''};
const revised=await (await scanSaved(saved.id)).json();
assert.equal(revised.check.balanced,true);
assert.equal(revised.draft.deferred.length,3);
assert.ok(revised.check.notes.some(n=>n.includes('Added from estimate')));
assert.equal(revised.draft.deferred.filter(d=>d.estimateCents===10900).length,1);
assert.equal(revised.draft.deferred[1].task,'Mount and balance four tires');
audit.subtotalCents++;
const mismatch=await (await scanSaved(saved.id)).json();
assert.equal(mismatch.check.balanced,false);
assert.deepEqual(mismatch.draft,checked);
audit.subtotalCents--;
result.output=[{content:[{type:'output_text',text:JSON.stringify({...mixed,pages:[{completed:['Oil and filter change']}]})}]}];
audit.lines[3].targetMiles=75000;
audit.lines[3].interval='Every 75K miles';
const held=await (await scanSaved(saved.id)).json();
assert.equal(held.check.review.length,1);
assert.equal(held.draft.deferred.length,3);
assert.equal(held.draft.deferred[2].targetMiles,null);
result.output=[{content:[{type:'output_text',text:JSON.stringify(mixed)}]}];
audit=null;
const failure=await (await scanSaved(saved.id)).json();
assert.ok(failure.check.failed);
assert.deepEqual(failure.draft,checked);
assert.equal(failure.cost,null);
audit={lines:[],subtotalCents:null,warnings:''};
result.output=originalOutput;
for(const estimateSection of ['absent','unclear']){
  const count=audits.length;
  const single={...nextDraft,estimateSection};
  result.output=[{content:[{type:'output_text',text:JSON.stringify(single)}]}];
  const one=await (await scanSaved(saved.id)).json();
  assert.equal(audits.length,count);
  assert.equal(one.check.skipped,true);
  assert.equal(one.check.uncertain,estimateSection==='unclear');
  assert.equal(one.cost,one.extractionCost);
  assert.equal(one.verificationCost,0);
  assert.deepEqual(one.draft.deferred,single.deferred);
}
result.output=originalOutput;
const beforeCount=files.size;
const priorCalls=calls.length;
assert.equal((await scanSaved(entry.id)).status,409);
assert.equal((await scanSaved('unknown')).status,409);
assert.equal(calls.length,priorCalls);
const analysis=await (await scanSaved(saved.id)).json();
assert.equal(analysis.hash,digest(pdf));
assert.equal(analysis.cost,0.00082);
assert.equal(analysis.draft.paidCents,null);
assert.equal(analysis.draft.miles,82503);
assert.deepEqual(analysis.draft.completed,['Inspection','Hardware replaced']);
assert.equal(analysis.draft.invoice,'A-125');
assert.equal(calls.length,priorCalls+1);
assert.deepEqual(await (await request('/journal')).json(),changes);
const apply={...entry,id:crypto.randomUUID(),existingId:saved.id,originalKey:saved.key,
  attachmentId:saved.attachment.id,miles:analysis.draft.miles,receipt:{...entry.receipt,scanUSD:analysis.cost,paidCents:null,paymentEvidence:'',invoice:nextDraft.invoice,deferred:nextDraft.deferred}};
assert.equal((await update({...apply,attachmentId:'wrong'})).status,409);
assert.equal((await update({...apply,key:'blue'})).status,422);
for(const invalid of [{priority:'bad'},{estimateCents:-1},{targetMiles:-5}]){
  assert.equal((await update({...apply,receipt:{...apply.receipt,deferred:[{...nextDraft.deferred[0],...invalid}]}})).status,422);
}
assert.equal((await update({...apply,receipt:{...apply.receipt,hash:'wrong'}})).status,422);
rejectWrite=true;
assert.equal((await update(apply)).status,409);
rejectWrite=false;
assert.deepEqual(await (await request('/journal')).json(),changes);
assert.equal((await update(apply)).status,204);
assert.equal((await update(apply)).status,200);
assert.equal((await update({...apply,id:crypto.randomUUID()})).status,409);
assert.equal((await scanSaved(saved.id)).status,409);
assert.equal(files.size,beforeCount);
const upgraded=await (await request('/journal')).json();
assert.equal(upgraded.length,changes.length+1);
const corrected=upgraded.find(x=>x.id===saved.id);
assert.equal(corrected.key,'white');
assert.equal(corrected.receipt.scanUSD,analysis.cost);
assert.equal(corrected.receipt.paidCents,null);
assert.equal(corrected.receipt.invoicedCents,12495);
assert.equal(upgraded.at(-1).estimateCents,15001);
assert.equal(upgraded.at(-1).targetMiles,84500);
assert.equal(upgraded.at(-1).priority,'soon');
assert.equal(corrected.beforeAnalysis.note,saved.note);
assert.equal(corrected.receipt.invoice,nextDraft.invoice);
assert.equal(corrected.attachment.id,saved.attachment.id);
assert.equal(upgraded.at(-1).sourceId,saved.id);
assert.deepEqual(Buffer.from(await (await request('/records/'+saved.attachment.id)).arrayBuffer()),pdf);
console.log('Existing document review, confirmation, reassignment, conflict and attachment reuse passed.');
