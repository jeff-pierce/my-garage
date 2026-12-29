import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const read=name=>readFileSync(name,'utf8');
const assets={'/carfax.mjs':read('worker/carfax.mjs')};
for(const name of ['pdf.min.mjs','pdf.worker.min.mjs']){
  assets['/'+name]='/*'+read('node_modules/pdfjs-dist/LICENSE')+'*/\n'+read('node_modules/pdfjs-dist/build/'+name);
}
mkdirSync('dist/server',{recursive:true});

writeFileSync('dist/server/index.js','const page='+JSON.stringify(read('worker/page.html'))+';\nconst assets='+JSON.stringify(assets)+';\n'+read('worker/index.js'));
