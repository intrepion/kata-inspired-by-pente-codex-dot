import {test} from 'node:test';
import assert from 'node:assert/strict';
test('opening, keyboard navigation, worker loss and retry, save and confirmed reset',async()=>{
 const nodes=new Map           ();
 let focused             , stored='', failStorage=false;
 class El {
  dataset                      ={}; children     =[]; handlers=new Map                      (); attrs                      ={};
  value='';textContent='';open=false;returnValue='';tabIndex=-1;hidden=false;
  classList={toggle(){}};
  append(e   ){this.children.push(e)}
  replaceChildren(){this.children=[]}
  setAttribute(k       ,v       ){this.attrs[k]=v}
  addEventListener(k       ,f              ){this.handlers.set(k,f)}
  emit(k       ,e    ={}){this.handlers.get(k)?.({target:this,preventDefault(){},...e})}
  focus(){focused=this;this.emit('focus')}
  showModal(){this.open=true}
  close(value       ){this.returnValue=value;this.open=false;this.emit('close')}
 }
 const el=(id       )=>{if(!nodes.has(id))nodes.set(id,new El());return nodes.get(id) };
 const workers               =[];
 class WorkerDouble{
  onerror          ;onmessage                               ; stopped=false;
  constructor(){workers.push(this)}
  postMessage(){}
  terminate(){this.stopped=true}
 }
 Object.assign(globalThis,{document:{getElementById:el,querySelector:(id       )=>el(id.slice(1)),createElement:()=>new El()},
  localStorage:{getItem(){return null},setItem(k       ,value       ){if(failStorage)throw Error('unavailable');stored=value}},Worker:WorkerDouble});
 await import('../../src/main.ts');
 const cells=el('board').children.flatMap(r=>r.children), click=(id       )=>el(id).emit('click');
 assert.equal(cells.length,169);assert.equal(cells[84].tabIndex,0);
 cells[84].emit('keydown',{key:'ArrowUp'});assert.equal(focused,cells[71]);
 cells[71].emit('keydown',{key:'End',ctrlKey:true});assert.equal(focused,cells[168]);
 cells[0].emit('click');assert.match(el('status').textContent,/opening requires/);assert.equal(stored,'');
 cells[84].emit('click');assert.ok(stored);assert.equal(cells[84].dataset.stone,'1');assert.equal(workers.length,1);
 workers[0].onerror ();assert.equal(workers[0].stopped,true);assert.match(el('status').textContent,/interrupted/);
 click('retry');assert.equal(workers.length,2);
 workers[0].onmessage ({data:85});assert.equal(cells[85].dataset.stone,'0');
 workers[1].onmessage ({data:85});assert.equal(cells[85].dataset.stone,'2');assert.equal(el('move-count').textContent,'2 moves played');
 const mode=el('mode'), dialog=el('confirm');mode.value='local';mode.emit('change');
 assert.equal(dialog.open,true);dialog.close('cancel');assert.equal(mode.value,'ai');assert.equal(el('move-count').textContent,'2 moves played');
 click('undo');assert.equal(el('move-count').textContent,'0 moves played');
 cells[84].emit('click');failStorage=true;click('restart');dialog.close('yes');
 assert.equal(el('move-count').textContent,'0 moves played');assert.match(el('save-note').textContent,/Saving unavailable/);

 // A malformed worker reply must not mutate the board; the retry can finish the turn.
 failStorage=false;
 cells[84].emit('click');
 const current=workers.at(-1);
 cells[86].emit('click');
 assert.equal(cells[86].dataset.stone,'0','clicks do not play Ink while AI is thinking');
 current.onmessage({data:null});
 assert.match(el('status').textContent,/interrupted/);
 assert.equal(el('move-count').textContent,'1 moves played');
 click('retry');
 current.onerror();
 assert.equal(workers.at(-1).stopped,false,'a stale error must not kill the new worker');
 workers.at(-1).onmessage({data:85});
 assert.equal(el('move-count').textContent,'2 moves played');

 mode.value='local';mode.emit('change');
 dialog.emit('cancel');assert.equal(dialog.returnValue,'cancel');
 dialog.close('cancel');assert.equal(mode.value,'ai');
 mode.value='local';mode.emit('change');dialog.close('yes');
 assert.equal(mode.value,'local');
 cells[84].emit('click');
 cells[84].emit('click');assert.match(el('status').textContent,/already has a stone/);
 cells[85].emit('click');assert.equal(cells[85].dataset.stone,'2');
 assert.equal(el('move-count').textContent,'2 moves played');
 click('undo');assert.equal(el('move-count').textContent,'1 moves played');

 cells[85].emit('keydown',{key:'Home'});assert.equal(focused,cells[78]);
 cells[78].emit('keydown',{key:'ArrowLeft'});assert.equal(focused,cells[78]);
 cells[78].emit('keydown',{key:'ArrowRight'});assert.equal(focused,cells[79]);
 cells[79].emit('keydown',{key:'ArrowDown'});assert.equal(focused,cells[92]);
 cells[92].emit('keydown',{key:'End'});assert.equal(focused,cells[103]);
 cells[103].emit('keydown',{key:'Home',ctrlKey:true});assert.equal(focused,cells[0]);

});
