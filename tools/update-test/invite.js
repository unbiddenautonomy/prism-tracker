// Does an invite end up in the installed app and not in some browser? Run by run.sh
// against a built site whose sheet link points at the pretend sheet.
// node invite.js <address> [folder for screenshots]
const {chromium,devices}=require(process.env.PLAYWRIGHT||'playwright');const U=process.argv[2];const out=process.argv[3];
const shot=(p,n)=>out?p.screenshot({path:out+'/'+n,fullPage:true}):null;
let f=0;const ok=(n,c,x)=>{if(!c)f++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' -> '+JSON.stringify(x)))};
const post=(b)=>fetch(U+'mock-sheet',{method:'POST',body:JSON.stringify({key:'test-key',...b})}).then(r=>r.json());
(async()=>{const b=await chromium.launch();
const mk=async(dev,icon,lang)=>{const c=await b.newContext({...devices[dev],defaultBrowserType:undefined,locale:lang||'en-US'});if(icon)await c.addInitScript(()=>Object.defineProperty(navigator,'standalone',{get:()=>true}));const p=await c.newPage();p.setDefaultTimeout(8000);return p};
const txt=p=>p.innerText('#app');const pin=async(p,s)=>{for(const d of s){await p.getByRole('button',{name:d,exact:true}).first().click();await p.waitForTimeout(60)}await p.waitForTimeout(900)};
const admin=(await post({action:'findPin',pin:'123456'})).people[0];
const tok=(await post({action:'login',user:admin.id,pin:'123456',phoneId:'ph-test-admin-1',phone:'A'})).token;
const person=await post({action:'savePerson',token:tok,name:'Anwar',role:'worker',active:true});
const inv=await post({action:'makeInvite',token:tok,id:person.saved});const code=inv.code;
// iPhone taps the link
let p=await mk('iPhone 13');await p.goto(U+'?i='+code);await p.waitForTimeout(1200);let t=await txt(p);
ok('iPhone link shows install steps, not the pad',/First, put Prism/.test(t)&&/Share button/.test(t)&&await p.locator('.numpad').count()===0,t);
ok('and the code to remember',t.replace(/\s/g,'').includes(code),t);await shot(p,'iphone-en.png');
p=await mk('iPhone 13',false,'hi-IN');await p.goto(U+'?i='+code);await p.waitForTimeout(1000);await shot(p,'iphone-hi.png');
// plain link later
p=await mk('iPhone 13');await p.goto(U);await p.waitForTimeout(1000);t=await txt(p);ok('plain link on a phone explains where the login is',/Already using Prism/.test(t),t);
// icon
p=await mk('iPhone 13',true);await p.goto(U);await p.waitForTimeout(1000);t=await txt(p);ok('from the icon: the code pad',/Invite code/.test(t)&&await p.locator('.numpad').count()===1&&/Already have a PIN/.test(t),t);await shot(p,'icon-en.png');
await pin(p,code);ok('the code still works after the link was opened',/Choose a 4-digit PIN/.test(await txt(p)),await txt(p));
await pin(p,'4826');await pin(p,'4826');ok('logged in from the icon',/Hello, Anwar/.test(await txt(p)),await txt(p));
await p.goto(U+'?i='+code);await p.waitForTimeout(900);ok('opening the link again where logged in goes to home',/Hello, Anwar/.test(await txt(p)),await txt(p));
// Android
p=await mk('Pixel 7');await p.goto(U+'?i=111222');await p.waitForTimeout(1000);t=await txt(p);
await p.evaluate(()=>{const e=new Event('beforeinstallprompt',{cancelable:true});e.prompt=()=>{window.asked=1};e.userChoice=Promise.resolve({outcome:'accepted'});window.dispatchEvent(e)});
const hasBtn=await p.getByRole('button',{name:'Install Prism'}).count();ok('Android: steps or a real Install button',/Install/.test(t)&&hasBtn===1,t);await shot(p,'android-en.png');
await p.getByRole('button',{name:'Install Prism'}).click();await p.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));await p.waitForTimeout(200);ok('Android: says what to do after installing',await p.evaluate(()=>window.asked)===1&&/Installed/.test(await txt(p)),await txt(p));
await p.getByText('Use it in this browser anyway').click();await p.waitForTimeout(900);ok('the browser can still be used',await p.locator('.numpad').count()===1&&/wrong, used/.test(await txt(p)),await txt(p));
// computer
p=await (await b.newContext()).newPage();await p.goto(U);await p.waitForTimeout(1000);ok('a computer goes straight to the code',/Invite code/.test(await txt(p))&&await p.locator('.numpad').count()===1,await txt(p));
// share message
const c=await b.newContext({...devices['Pixel 7'],permissions:['clipboard-read','clipboard-write']});await c.addInitScript(()=>{navigator.share=async(o)=>{window.shared=o.text}});p=await c.newPage();p.setDefaultTimeout(8000);
await p.goto(U);await p.evaluate(()=>localStorage.setItem('prism.settings.v1',JSON.stringify({sheetKey:'test-key',lang:'en'})));await p.reload();await p.getByText('I already have an account').click();await p.waitForTimeout(500);await pin(p,'123456');await p.getByRole('button',{name:"Yes, that's me"}).click();await p.waitForTimeout(900);await p.goto(U+'#/people');await p.waitForTimeout(900);await p.getByText('Anwar').click();await p.getByRole('button',{name:'Code for a new phone'}).click();await p.getByRole('button',{name:'Send on WhatsApp'}).click();
const s=await p.evaluate(()=>window.shared);ok('the message has one short link',/\?i=\d{6}\n/.test(s)&&!/script\.google/.test(s)&&!/s=/.test(s),s);
await b.close();console.log(f?f+' FAILED':'ALL PASSED');process.exit(f?1:0)})().catch(e=>{console.error(e);process.exit(1)});
