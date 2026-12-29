// CARFAX Car Care desktop print layout. Keep PDF text in the browser.
const datePattern=/^(\d\d)\/(\d\d)\/(\d{4})$/;
const milesPattern=/^([\d,]+)\s*mi$/;
const unsupported='Could not match the summary to the detailed records. Print all pages of CARFAX Car Care Service History from a desktop browser and try again.';
function check(ok){if(!ok)throw Error(unsupported)}

export async function readHistory(file){
  if(!file.size||file.size>15*1024*1024)throw Error('Choose a CARFAX PDF up to 15 MB.');
  const pdf=await import('/pdf.min.mjs');
  pdf.GlobalWorkerOptions.workerSrc='/pdf.worker.min.mjs';
  const task=pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,stopAtErrors:true});
  task.onPassword=()=>task.destroy();
  try{
    const doc=await task.promise;
    check(doc.numPages<=100);
    const items=[];
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i);
      for(const item of (await page.getTextContent()).items){
        const s=item.str?.trim();
        if(s)items.push({s,x:Math.round(item.transform[4])});
      }
      check(items.length<80000);
    }
    return parseHistory(items);
  }finally{await task.destroy()}
}

export function parseHistory(items){
  const dates=items.filter(t=>datePattern.test(t.s));
  const columns=[...new Set(dates.map(t=>t.x))].sort((a,b)=>a-b);
  check(columns.length===2&&items.some(t=>/carfax/i.test(t.s)));
  const [left,right]=columns;
  const summary=dates.filter(t=>t.x===left);
  const readings=items.filter(t=>t.x<right&&milesPattern.test(t.s));
  const summaryShops=items.filter(t=>t.x===left&&t.s!=='Date'&&!datePattern.test(t.s));
  const details=dates.filter(t=>t.x===right);
  check(summary.length<=250&&summary.length===details.length&&summary.every((t,i)=>t.s===details[i].s));
  // Text order follows the cards. Controls and navigation are drawn separately.
  const lines=items.filter(({s,x})=>(x===right||x>right&&milesPattern.test(s))&&
    !/^\(https?:|intp=cc\)|^Odometer$/.test(s)).map(t=>t.s);
  const starts=lines.flatMap((s,i)=>datePattern.test(s)?[i]:[]);
  check(starts.length===summary.length);
  const visits=starts.map((i,n)=>{
    check(lines[i-1]==='Date');
    const shop=lines[i-2];
    const date=lines[i].replace(datePattern,'$3-$1-$2');
    const end=n+1<starts.length?starts[n+1]-2:lines.length;
    const miles=lines[i+1]?.match(milesPattern);
    const pos=i+(miles?2:1);
    check(lines[pos]==='Services Performed'&&shop&&shop.length<=150);
    const services=lines.slice(pos+1,end);
    check(services.length&&services.join(' · ').length<=1750);
    const kind=services.some(s=>/^(registration|title |vehicle purchase|loan or lien|first owner)/i.test(s))?'Registration':
      services.some(s=>/emissions inspection/i.test(s))?'Emissions':
      services[0]==='Inspection performed'?'Inspection':'Service';
    return {date,shop,miles:miles?Number(miles[1].replaceAll(',','')):null,services,kind};
  });
  const recorded=visits.filter(v=>v.miles!=null);
  check(recorded.length===readings.length&&recorded.every((v,i)=>v.miles===Number(readings[i].s.match(milesPattern)[1].replaceAll(',',''))));
  check(visits.every(v=>summaryShops.some(t=>t.s===v.shop)));
  return visits;
}

export function compare(v,history){
  const same=history.filter(e=>e.date===v.date&&e.carfax?.shop===v.shop);
  if(same.some(e=>e.miles===v.miles&&JSON.stringify(e.carfax.services)===JSON.stringify(v.services)))
    return 'Already imported';
  if(same.length)return 'Changed since import. Saving adds a separate record.';
  const match=history.find(e=>!e.carfax&&(e.date===v.date||
    (Math.abs(Date.parse(e.date)-Date.parse(v.date))<=86400000&&
      (e.receipt?.shop?.toLowerCase()===v.shop.toLowerCase()||v.miles!=null&&e.miles===v.miles))));
  return match?'Possible match · '+match.date+' · '+match.note.slice(0,140):'';
}
