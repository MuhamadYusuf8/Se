// Shared helpers for all pages. Data now comes from the backend API (/api), not localStorage.
const $=s=>document.querySelector(s),rp=n=>'Rp '+Number(n).toLocaleString('id-ID');
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LOGO='<svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><path d="M17 3c5 5 7 9 0 16C10 12 12 8 17 3zM4 14c6-1 10 1 13 8-7 2-12-1-13-8zM30 14c-6-1-10 1-13 8 7 2 12-1 13-8z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>';

// Opening the HTML file directly cannot reach the server: explain how to start it instead.
const OFFLINE=location.protocol==='file:';
if(OFFLINE)document.body.innerHTML='<div class="c col" style="max-width:560px;margin:60px auto"><h2>Start the server first</h2><div>This app now needs its backend. In a terminal in the project folder run <b>npm install</b> once, then <b>npm start</b>, and open <b>http://localhost:3000</b>.</div></div>';

// Calls the backend. Throws an Error with the server's message when the request fails.
async function api(path,{method='GET',body,form}={}){
 const opt={method,headers:{},credentials:'same-origin'};
 if(form)opt.body=form;
 else if(body!==undefined){opt.headers['Content-Type']='application/json';opt.body=JSON.stringify(body)}
 let r;
 try{r=await fetch('/api'+path,opt)}catch(e){throw new Error('Cannot reach the server. Is it running?')}
 let data=null;try{data=await r.json()}catch(e){}
 if(r.status===401&&!path.startsWith('/auth/')){location.href='index.html';throw new Error('Please login first.')}
 if(!r.ok)throw new Error((data&&data.error)||`Request failed (${r.status})`);
 return data}

// Wraps an async action so any error is shown to the user instead of failing silently.
const act=fn=>async(...a)=>{try{return await fn(...a)}catch(e){alert(e.message)}};

// Sends the user back to the login page unless they are logged in with this role.
async function guard(role){
 if(OFFLINE)return null;
 const {user}=await api('/auth/me');
 if(!user||user.role!==role){location.href=user?(user.role==='admin'?'admin.html':'applicant.html'):'index.html';return null}
 return user}
async function logout(){try{await api('/auth/logout',{method:'POST'})}finally{location.href='index.html'}}

const TG={valid:'ok',approved:'ok',confirmed:'ok',review:'wt',paid:'wt',pending:'wt',draft:'wt',revision:'er',rejected:'er'};
const tag=t=>`<span class="tag ${TG[t]||'wt'}">${esc(t)}</span>`;
function layout(role,items,on,title,sub,html,right){
 $('#app').innerHTML=`<div class="r"><nav class="nav" aria-label="Main"><div class="lg">${LOGO}<div>President University<small>${role}</small></div></div>`+
 items.map(i=>`<button class="nv ${i[0]===on?'on':''}" onclick="go('${i[0]}')">${i[1]}</button>`).join('')+
 `<div style="flex:1"></div><button class="nv" onclick="logout()">Logout</button></nav><main class="m"><div class="t"><div><h1>${title}</h1><div class="mu">${sub}</div></div><div>${right||''}</div></div>${html}</main></div>`}

// Opens a modal edit form. fields: [{name,label,type:'text'|'email'|'number'|'date'|'select'|'textarea',value,options:[[value,label]],required,max,hint}]
// onSave(data) may throw: the server's message is shown inside the form and the form stays open.
function formDialog(title,fields,onSave){
 let d=$('#dlg');if(!d){d=document.createElement('dialog');d.id='dlg';document.body.appendChild(d)}
 const input=f=>{const id='f_'+f.name,v=f.value==null?'':f.value;
  if(f.type=='select')return `<select id="${id}" name="${f.name}">${f.options.map(([val,l])=>`<option value="${esc(val)}" ${String(val)===String(v)?'selected':''}>${esc(l)}</option>`).join('')}</select>`;
  if(f.type=='textarea')return `<textarea id="${id}" name="${f.name}" rows="3" maxlength="${f.max||500}">${esc(v)}</textarea>`;
  return `<input id="${id}" name="${f.name}" type="${f.type||'text'}" value="${esc(v)}"${f.required?' required':''}${f.max?` maxlength="${f.max}"`:''}${f.type=='number'?' min="0" step="1"':''}>`};
 d.innerHTML=`<form class="col" style="gap:14px" novalidate><h2>${esc(title)}</h2>`+
  fields.map(f=>`<div><label for="f_${f.name}">${esc(f.label)}</label>${input(f)}${f.hint?`<div class="mu" style="font-size:12px;margin-top:4px">${esc(f.hint)}</div>`:''}</div>`).join('')+
  `<div class="al er" data-err hidden role="alert"></div><div class="g" style="gap:10px;justify-content:flex-end"><button type="button" class="b s" data-cancel>Cancel</button><button type="submit" class="b p s">Save</button></div></form>`;
 const form=d.querySelector('form'),err=form.querySelector('[data-err]'),btn=form.querySelector('[type=submit]');
 form.querySelector('[data-cancel]').onclick=()=>d.close();
 form.onsubmit=async e=>{e.preventDefault();const data={};
  for(const f of fields){const v=form.elements[f.name].value;data[f.name]=f.type=='number'?(v===''?null:Number(v)):v}
  btn.disabled=true;err.hidden=true;
  try{await onSave(data);d.close()}catch(x){err.textContent=x.message;err.hidden=false}finally{btn.disabled=false}};
 d.showModal();(form.querySelector('input,select,textarea')||btn).focus()}
