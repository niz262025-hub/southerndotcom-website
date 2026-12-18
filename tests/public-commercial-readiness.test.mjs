import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { importSrc } from './helpers/load-src.mjs';
import { publicAvailability, PUBLIC_TRIAL_POLICY } from '../src/publicAvailability.js';

const {SessionProvider}=await importSrc('session.jsx');
const {MyOpsHomePage, SolutionsPage, PricingPage, SolutionPage}=await importSrc('App.jsx');
const {FoundersPromo}=await importSrc('FoundersPromo.jsx');
const slugs=['opsfinance','opsp','opsflow','opshr','opsrental'];
const locked={signedIn:false,products:Object.fromEntries(slugs.map(slug=>[slug,'coming_soon']))};

const unknown=[undefined, null, {}, {enabled:false,status:'ready',products:{opsfinance:'active'},signedIn:true}, {enabled:true,status:'loading',products:{opsfinance:'active'},signedIn:true}, {enabled:true,status:'unavailable',products:{opsfinance:'none'}}, {enabled:true,status:'ready',products:null}, {enabled:true,status:'ready',products:{}}, {enabled:true,status:'ready',products:{opsfinance:'unknown'}}, {enabled:true,status:'ready',products:{opsfinance:'active'},signedIn:false}];
test('unknown, disabled, loading, failed, missing and invalid product states fail closed',()=>{
  for (const session of unknown) assert.equal(publicAvailability(session,{slug:'opsfinance'}),'coming_soon');
});
test('only a signed-in active status enables existing launch and none never enables checkout',()=>{
  const session={enabled:true,status:'ready',signedIn:true,products:{opsfinance:'active',opsp:'none',opsflow:'coming_soon'}};
  assert.equal(publicAvailability(session,{slug:'opsfinance'}),'active');
  assert.equal(publicAvailability(session,{slug:'opsp'}),'available');
  assert.equal(publicAvailability(session,{slug:'opsflow'}),'coming_soon');
  assert.equal(publicAvailability(session,{slug:'opsfinance',comingSoon:true}),'coming_soon');
});
async function mount(component, responder){
  const dom=new JSDOM('<div id="root"></div>',{url:'https://www.myops.com.my/'});
  const keys=['window','document','Element','HTMLElement','fetch','IS_REACT_ACT_ENVIRONMENT'];
  const originals=Object.fromEntries(keys.map(k=>[k,globalThis[k]]));
  const calls=[];
  Object.assign(globalThis,{window:dom.window,document:dom.window.document,Element:dom.window.Element,HTMLElement:dom.window.HTMLElement,IS_REACT_ACT_ENVIRONMENT:true,fetch:async(url,init)=>{const body=JSON.parse(init.body);calls.push(body);return responder(body);}});
  const root=createRoot(document.getElementById('root'));
  await act(async()=>root.render(createElement(SessionProvider,{enabled:true},component)));
  return {calls,cleanup:async()=>{await act(async()=>root.unmount());dom.window.close();Object.assign(globalThis,originals);}};
}
const cards=()=>[...document.querySelectorAll('#applications [data-application]')];
const assertLockedHome=()=>{
  assert.equal(cards().length,9);
  for (const card of cards()){
    assert.match(card.textContent,/Coming Soon/);
    assert.equal(card.querySelector('a,button'),null);
  }
};
test('homepage first paint, delayed resolution and resolved five unreleased apps never display Subscribe',async()=>{
  let resolveSession;
  const view=await mount(createElement(MyOpsHomePage),body=>body.action==='session'?new Promise(resolve=>{resolveSession=resolve;}):Response.json({available:false}));
  try{
    assertLockedHome();
    await act(async()=>resolveSession(Response.json(locked)));
    assertLockedHome();
  }finally{await view.cleanup();}
});
test('homepage network failure and incomplete response remain closed',async()=>{
  for(const responder of [()=>{throw new Error('offline');},()=>Response.json({signedIn:false,products:{opsfinance:'coming_soon'}})]){
    const view=await mount(createElement(MyOpsHomePage),responder);
    try{assertLockedHome();}finally{await view.cleanup();}
  }
});
test('Solutions displays shared availability and OpsRental Learn More stays on Central',async()=>{
  const view=await mount(createElement(SolutionsPage),()=>Response.json(locked));
  try{
    const tiles=[...document.querySelectorAll('.solution-tile')].filter(tile=>!tile.classList.contains('service-tile'));
    assert.equal(tiles.length,9);
    assert.ok(tiles.every(tile=>tile.textContent.includes('Coming Soon')));
    assert.equal(document.querySelector('a[aria-label="Learn more about OpsRental"]').getAttribute('href'),'/solutions/opsrental');
  }finally{await view.cleanup();}
});
test('all five product details show safe states without application host links',async()=>{
  for(const slug of slugs){
    const view=await mount(createElement(SolutionPage,{route:'/solutions/'+slug}),()=>Response.json(locked));
    try{
      assert.match(document.querySelector('main').textContent,/Coming Soon/);
      assert.equal(document.querySelector('main a[href^="https://"]'),null);
      assert.equal(document.querySelector('main button'),null);
    }finally{await view.cleanup();}
  }
});
test('active OpsFinance delegates launch to existing server flow and denial stays visible',async()=>{
  const view=await mount(createElement(SolutionPage,{route:'/solutions/opsfinance'}),body=>{
    if(body.action==='session')return Response.json({signedIn:true,products:{opsfinance:'active'}});
    return Response.json({error:'This application is coming soon.'},{status:403});
  });
  try{
    const button=document.querySelector('main .product-action button');
    assert.equal(button.textContent,'Open App');
    await act(async()=>button.click());
    assert.ok(view.calls.some(c=>['launch','launch-options'].includes(c.action)&&c.product==='opsfinance'));
    assert.match(document.querySelector('main [role=status]').textContent,/coming soon/i);
  }finally{await view.cleanup();}
});
test('Pricing shows nine statuses, explicit trial closure and four disabled checkout controls',async()=>{
  const view=await mount(createElement(PricingPage),()=>Response.json(locked));
  try{
    const main=document.querySelector('main');
    assert.equal(main.querySelectorAll('button[disabled]').length,4);
    assert.equal(main.querySelectorAll('.coming-soon-label').length,9);
    assert.match(main.textContent,/168 hours/);
    assert.match(main.textContent,/30 counted operations/);
    assert.doesNotMatch(main.textContent,/Start Free Trial|Manual activation|Enquire Now/);
    assert.ok(!view.calls.some(c=>['checkout','trial_start'].includes(c.action)));
  }finally{await view.cleanup();}
});
test('production homepage offer never requests trial status or activation and checkout stays disabled',async()=>{
  const view=await mount(createElement(FoundersPromo,{production:true}),body=>Response.json(body.action==='session'?locked:{available:false}));
  try{
    assert.match(document.querySelector('#free-trial').textContent,/Free trial — Coming Soon/);
    assert.match(document.querySelector('#free-trial').textContent,/168 hours/);
    assert.match(document.querySelector('#free-trial').textContent,/30 counted operations/);
    assert.equal(document.querySelectorAll('.pricing-cards button[disabled]').length,4);
    assert.ok(!view.calls.some(c=>['checkout','trial_status','trial_start'].includes(c.action)));
    assert.match(PUBLIC_TRIAL_POLICY,/Registration does not activate a trial/);
  }finally{await view.cleanup();}
});
