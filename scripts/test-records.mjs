import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
const objects=new Map();
const BUCKET={
 get:key=>objects.get(key),
 async put(key,value,options){
   const bytes=await new Response(value).arrayBuffer();
   objects.set(key,{body:bytes,customMetadata:options.customMetadata,json:()=>new Response(bytes).json()});
   return objects.get(key);
 }
};
const origin='https://garage.example';
const request=(path,body)=>worker.fetch(new Request(origin+path,body?{method:'POST',body,headers:{origin,...(typeof body==='string'?{'content-type':'application/json'}:{})}}:{}),{BUCKET});
const html=await (await request('/')).text();
new Function(html.split('<script>')[1].split('</script>')[0]);
const entry=key=>JSON.stringify({key,id:crypto.randomUUID(),date:'2026-03-01',note:'Changed wiper blades',miles:null});
assert.equal((await request('/journal',entry('a'))).status,204);
for(const data of ['%PDF-test','\x89PNG\r\n\x1a\n','invalid']){
 const form=new FormData();
 form.append('entry',entry('b'));
 const bytes=Buffer.from(data,'latin1');
 form.append('document',new Blob([bytes]),'invoice');
 const response=await request('/journal',form);
 if(data==='invalid'){assert.equal(response.status,415);continue}
 assert.equal(response.status,204);
 const records=await (await request('/journal')).json();
 assert.equal(records[0].key,'a');
 assert.equal(records[0].attachment,undefined);
 assert.equal(records.at(-1).key,'b');
 const file=await request('/records/'+records.at(-1).attachment.id);
 assert.deepEqual(Buffer.from(await file.arrayBuffer()),bytes);
}
const settings={id:crypto.randomUUID(),action:'preferences',key:'garage',note:'Preferences',previous:null,days:3,resume:'2027-01-01',miles:null};
const post=async data=>(await request('/journal',JSON.stringify(data))).status;
assert.equal(await post({...settings,days:2}),422);
assert.equal(await post(settings),204);
assert.equal(await post({...settings,id:crypto.randomUUID()}),412);
const ref=crypto.randomUUID();
const reminder={id:ref,ref,key:'a',action:'reminder',previous:null,date:'2027-01-01',note:'Wipers',miles:null,done:false};
assert.equal(await post(reminder),204);
assert.equal(await post({...reminder,id:crypto.randomUUID(),previous:ref,date:'2027-02-01'}),204);
assert.equal((await (await request('/journal')).json()).at(-1).date,'2027-02-01');

// Exercise the rendered summary without touching live records.
const nodes={};
const element=()=>({
 children:[],append(...items){this.children.push(...items)},
 replaceChildren(...items){this.children=items},
 get childElementCount(){return this.children.length}
});
const document={createElement:element,getElementById:id=>nodes[id]??=element()};
const script=html.split('<script>')[1].split('</script>')[0];
const draw=new Function('document',script.slice(0,script.indexOf('function render(){'))+`
rows=[{siteKey:'a',title:'Test car'}];
return (data,offset)=>{events=data;const current=day(offset);const real=day;day=()=>current;renderAutomation();day=real;return !$('digest').hidden}`)(document);
const today=new Date();
today.setMinutes(today.getMinutes()-today.getTimezoneOffset());
const date=today.toISOString().slice(0,10);
const due={...reminder,date};
assert.equal(draw([due],0),true);
assert.equal(draw([due,{...settings,resume:'2099-01-01'}],0),false);
const reviewed=[due,{...settings,resume:''},{action:'review',date}];
assert.equal(draw(reviewed,2),false);
assert.equal(draw(reviewed,3),true);
assert.equal(draw([due,{...due,done:true}],0),false);

const inventory=await (await request('/inventory')).json();
const saw=inventory.find(r=>/STIHL 029/i.test(r.title));
const recall={action:'recall',campaign:'97-070',id:crypto.randomUUID(),key:saw.id||saw.title,status:'completed',
  date:null,miles:null,confirmed:true,details:'Dealer visit',note:'Recall',previous:null};
for(const wrong of [{campaign:'unknown'},{key:'other'},{status:'dismissed'},{status:['completed']},{date:'2099-01-01'},{confirmed:false}]){
  assert.equal(await post({...recall,...wrong}),422);
}
assert.equal(await post(recall),204);
assert.equal(await post(recall),200);
const reopen={...recall,id:crypto.randomUUID(),status:'open',details:''};
assert.equal(await post(reopen),412);
assert.equal(await post({...reopen,previous:recall.id}),204);
assert.equal(await post({...recall,id:crypto.randomUUID(),previous:reopen.id,status:'excluded',date:'2009-05-02'}),204);
const updates=(await (await request('/journal')).json()).filter(e=>e.action==='recall');
assert.deepEqual(updates.map(e=>e.status),['completed','open','excluded']);
assert.equal(updates[0].date,null);
const pending=new Function('document','saw','data',script.slice(0,script.indexOf('function planReminder('))+
  'events=data;return tasks(saw).length');
assert.equal(pending(document,saw,[{...due,done:true}]),1);
assert.equal(pending(document,saw,updates.slice(0,1)),0);
assert.equal(pending(document,saw,updates.slice(0,2)),1);
assert.equal(pending(document,saw,updates),0);
console.log('Recall history, scope, stale writes and reopening passed.');
