// Loopback-only demo. Never attach production storage or forward Site credentials.
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {spawnSync} from 'node:child_process';
import {parseEnv} from 'node:util';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import worker from '../dist/server/index.js';

const port = Number(process.argv[2] || 4183);
const base = 'http://127.0.0.1:' + port;
const files = new Map();
const env = {BUCKET:{
  get:key=>files.get(key),
  delete:key=>files.delete(key),
  async put(key,value,options){
    const body = await new Response(value).arrayBuffer();
    if(options?.onlyIf && (options.onlyIf.etagMatches!==undefined ?
      files.get(key)?.etag!==options.onlyIf.etagMatches : files.has(key)))return null;
    const obj = {etag:crypto.randomUUID(),body,json:()=>new Response(body).json(),customMetadata:options?.customMetadata};
    files.set(key,obj);
    return obj;
  }
}};
const rows = await (await worker.fetch(new Request(base+'/inventory'),env)).json();
await env.BUCKET.put('inventory',JSON.stringify(rows.map(({title,group},i)=>({
  title,group,id:null,card:i===2?'65,200 miles on November 27, 2026':i===3?'115,200 miles':i>8?'81,000 miles':''
}))));

// This fixture never contacts OpenAI. Only the exact generated PDF uses its canned response.
const sampleData={vehicle:'2019 Honda Odyssey',vin:'',date:'2026-12-18',miles:67100,shop:'Sample Auto',
  invoice:'DEMO-417',paidCents:12495,completed:['Changed oil and filter','Tires rotated'],
  deferred:[{task:'Replace cabin air filter',due:''}],warnings:'Sample extraction. No API call.'};
const lines=['Sample Auto   DEMO-417','2019 Honda Odyssey   2026-12-18   67,100 miles',
  'Changed oil and filter. Tires rotated.','Deferred: Replace cabin air filter','Paid USD 124.95'];
const stream='BT /F1 12 Tf 50 720 Td 20 TL '+lines.map(x=>'('+x+') Tj T*').join(' ')+' ET';
const parts=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'];
let sample='%PDF-1.4\n',offsets='';
for(const [i,body] of parts.entries()){
  offsets+=String(sample.length).padStart(10,'0')+' 00000 n \n';
  sample+=(i+1)+' 0 obj\n'+body+'\nendobj\n';
}
sample+='xref\n0 6\n0000000000 65535 f \n'+offsets+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+sample.length+'\n%%EOF\n';
env.previewReceipt={hash:createHash('sha256').update(sample).digest('hex'),data:sampleData};

createServer(async (req,res)=>{
  try {
    if(req.headers.host!==new URL(base).host || !['GET','POST'].includes(req.method) ||
       (req.headers.origin && req.headers.origin!==base)){
      res.writeHead(403).end();
      return;
    }
    if(req.url==='/sample-receipt' && req.method==='GET'){
      res.writeHead(200,{'Content-Type':'application/pdf'}).end(sample);
      return;
    }
    if(req.url==='/' && req.method==='GET'){
      const page = await readFile(new URL('../worker/page.html',import.meta.url),'utf8');
      res.writeHead(200,{'content-type':'text/html;charset=utf-8','cache-control':'no-store'});
      const scanPage=page.replace('id="apiState" hidden','id="apiState"')
        .replace('Local API status','Offline demo. Choose Try sample receipt.');
      res.end(scanPage.replace('id="sample" hidden','id="sample"').replace('<title>My Garage','<title>Local sample | My Garage')
        .replace('<main>','<main><small style="margin-bottom:12px">Local preview · Sample mileage · Changes are temporary</small>'));
      return;
    }
    const request = new Request(base+req.url,{
      method:req.method,headers:req.headers,body:req.method==='POST'?req:undefined,duplex:'half'
    });
    const result = await worker.fetch(request,env);
    res.writeHead(result.status,Object.fromEntries(result.headers)).end(Buffer.from(await result.arrayBuffer()));
  } catch {
    res.writeHead(500).end();
  }
}).listen(port,'127.0.0.1',()=>console.log(base));
