import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {parseHistory,compare} from '../worker/carfax.mjs';

const items=[
  [30,'01/01/2024'],[140,'1,234mi'],[30,'Test Shop'],[250,'Test Shop'],
  [250,'Date'],[250,'01/01/2024'],[400,'1,234 mi'],[250,'Services Performed'],
  [250,'Vehicle serviced'],[510,'Edit Record'],[30,'CARFAX'],[250,'Tires rotated']
].map(([x,s])=>({x,s}));
const [v]=parseHistory(items);
assert.deepEqual(v,{shop:'Test Shop',date:'2024-01-01',miles:1234,kind:'Service',services:['Vehicle serviced','Tires rotated']});
assert.throws(()=>parseHistory(items.slice(1)));
assert.throws(()=>parseHistory(items.filter(t=>t.x!==400)));
const receipt={date:'2023-12-31',receipt:{shop:v.shop,paidCents:3500},note:'Oil change',attachment:{name:'test.pdf'}};
assert.match(compare(v,[receipt]),/Possible match/);

const origin='http://localhost';
const vehicle={title:'Test car',id:null,group:'Vehicles'};
let history=[{...receipt,key:vehicle.title,action:'note',id:crypto.randomUUID()}],version='v1';
const BUCKET={
  get:k=>k==='inventory'?{json:()=>[vehicle]}:{etag:version,json:()=>structuredClone(history)},
  put:(key,data,options)=>{
    assert.equal(key,'maintenance-journal-v1');
    assert.equal(options.onlyIf.etagMatches,version);
    history=JSON.parse(data);
    version=crypto.randomUUID();
    return {etag:version};
  }
};
const post=(visits,extra={})=>worker.fetch(new Request(origin+'/journal',{method:'POST',
  headers:{origin,'content-type':'application/json'},
  body:JSON.stringify({title:vehicle.title,key:vehicle.title,version,confirmed:true,action:'carfax',visits,...extra})
}),{BUCKET}).then(r=>r.status);
assert.equal(await post([v],{confirmed:false}),422);
assert.equal(await post([v],{key:'unknown'}),422);
assert.equal(await post([v,{...v,date:'2024-02-31'}]),422);
assert.equal(await post([v,v]),409);
assert.equal(history.length,1);
assert.equal(await post([v]),204);
assert.equal(await post([v],{version:'v1'}),409);
assert.equal(await post([v]),409);
assert.equal(history.length,2);
assert.equal(history[0].receipt.paidCents,3500);
assert.equal(history[0].attachment.name,'test.pdf');
assert.equal(compare(v,history),'Already imported');
assert.match(compare({...v,miles:1250},history),/Changed/);
console.log('CARFAX parsing, matching, invoice preservation, atomic save and repeat import passed.');
