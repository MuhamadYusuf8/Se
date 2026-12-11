// Admin dashboard. Each tab loads its data from /api/admin/... and re-renders after every action.
let U=null,D=null,tab='adm';
const TABS=[['adm','Admissions'],['pay','Payments'],['enr','Enrollments'],['maj','Majors'],['db','Database']];
const URL_OF={adm:'admissions',pay:'payments',enr:'enrollments',maj:'majors',db:'database'};
const go=t=>{tab=t;load()};
const load=act(async()=>{const t=tab,d=await api('/admin/'+URL_OF[t]);if(t===tab){D=d;draw()}});

function draw(){let h='';const t=TABS.find(x=>x[0]==tab)[1];
 if(tab=='adm'){const s=D.stats;
  h=`<div class="g">${[['Total',s.total],['Awaiting verification',s.review],['Revision requested',s.revision],['Verified',s.valid]].map(x=>`<div class="c f1" style="padding:20px"><div class="mu" style="font-size:13px;font-weight:600">${x[0]}</div><div style="font-size:32px;font-weight:700">${x[1]}</div></div>`).join('')}</div>`+
  tbl(['Admission ID','Name','Major','Documents','Status',''],D.rows.map(a=>[esc(a.code),`${esc(a.name)}<div class="mu" style="font-size:13px">${esc(a.email)}${a.phone?' · '+esc(a.phone):''}</div>`,esc(a.major||'-'),a.docs.map(d=>`<a href="/api/documents/${d.id}" title="${esc(d.label)}">${esc(d.name)}</a>`).join('<br>')||'-',tag(a.status)+(a.status=='revision'&&a.note?`<div class="mu" style="font-size:13px">${esc(a.note)}</div>`:''),a.status=='review'?`<button class="b p s" onclick="verify(${a.id})">Verify</button> <button class="b d s" onclick="revise(${a.id})">Request revision</button>`:'']))}
 if(tab=='pay')h=tbl(['Invoice','Applicant','Amount','Method','Status',''],D.rows.map(p=>[esc(p.invoice_no),`${esc(p.name)}<div class="mu" style="font-size:13px">${esc(p.code)}</div>`,rp(p.amount),esc(p.method||'-'),tag(p.status),p.status=='paid'?`<button class="b p s" onclick="pst(${p.id},'approved')">Approve</button> <button class="b d s" onclick="pst(${p.id},'rejected')">Reject</button>`:'']));
 if(tab=='enr')h=tbl(['Applicant','Class','Date','Status',''],D.rows.map(e=>[esc(e.name),esc(e.course),esc(e.created_at.slice(0,10)),tag(e.status),e.status=='pending'?`<button class="b p s" onclick="est(${e.id},'confirmed')">Verify</button> <button class="b d s" onclick="est(${e.id},'rejected')">Reject</button>`:'']));
 if(tab=='maj')h=`<div class="c g" style="align-items:flex-end"><div class="f1"><label for="mn">Major name</label><input id="mn" maxlength="100"></div><div class="f1"><label for="mf">Faculty</label><input id="mf" maxlength="100"></div><div style="width:120px"><label for="mq">Quota</label><input id="mq" type="number" min="0" value="40"></div><div style="width:160px"><label for="mfee">Fee (Rp)</label><input id="mfee" type="number" min="0" value="5000000"></div><button class="b p" onclick="addMaj()">Add major</button></div>`+
  tbl(['ID','Major','Faculty','Applicants / Quota','Fee',''],D.rows.map(m=>[esc(m.code),esc(m.name),esc(m.faculty),m.used+' / '+m.quota,rp(m.fee),m.used||m.classes?`<span class="mu" style="font-size:13px">In use</span>`:`<button class="b d s" onclick="delMaj(${m.id})">Delete</button>`]));
 if(tab=='db'){const total=D.tables.reduce((n,x)=>n+(x.table=='sessions'?0:x.rows),0);
  const dl=(f,title,desc,primary)=>`<div class="row f1" style="align-items:flex-start;flex-direction:column"><div><b>${title}</b><div class="mu" style="font-size:13px">${desc}</div></div><a class="b ${primary?'p':''} s" style="text-decoration:none" href="/api/admin/database/export/${f}" download>Download</a></div>`;
  h=`<div class="c col"><h2>Download database</h2><div class="mu">Full export of every table: structure (CREATE TABLE) and all data (INSERT), like an export from phpMyAdmin or Supabase. Login sessions are left out.</div>
  <div class="g">${dl('mysql','SQL – MySQL / MariaDB','For phpMyAdmin / XAMPP: open phpMyAdmin, create a database, then use the Import tab.',true)}${dl('sqlite','SQL – SQLite','Plain SQL text in the app\'s own SQLite format. Opens in any text editor or DB Browser for SQLite.')}${dl('db','SQLite database file (.db)','The database file itself. Open it with DB Browser for SQLite or the VS Code "SQLite Viewer" extension.')}</div></div>`+
  `<div class="c col"><h2>Current contents</h2><div class="mu">Engine: ${esc(D.engine)} · ${total} rows · ${(D.size/1024).toFixed(0)} KB</div></div>`+
  tbl(['Table','Rows'],D.tables.map(x=>[`<code>${esc(x.table)}</code>`,x.table=='sessions'?`${x.rows} <span class="mu" style="font-size:13px">(not exported)</span>`:x.rows]))}
 layout('Admin',TABS,tab,tab=='db'?'Database':'Manage '+t,'Verify, approve and manage admission data.',h,`<span class="mu">${esc(U.name)}</span>`)}
function tbl(h,rows){return `<div class="c" style="overflow:auto"><table><thead><tr>${h.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map(c=>`<td>${c}</td>`).join('')+'</tr>').join('')||`<tr><td colspan="${h.length}" class="mu">No data yet.</td></tr>`}</tbody></table></div>`}

const post=(url,body)=>api(url,{method:'POST',body});
const verify=act(async id=>{await post(`/admin/admissions/${id}/verify`);await load()});
const revise=act(async id=>{const note=prompt('Reason for revision:');if(note===null)return;await post(`/admin/admissions/${id}/revise`,{note});await load()});
const pst=act(async(id,status)=>{await post(`/admin/payments/${id}/status`,{status});await load()});
const est=act(async(id,status)=>{await post(`/admin/enrollments/${id}/status`,{status});await load()});
const addMaj=act(async()=>{const name=$('#mn').value.trim(),faculty=$('#mf').value.trim();if(!name||!faculty)return alert('Fill name and faculty.');
 await post('/admin/majors',{name,faculty,quota:Number($('#mq').value),fee:Number($('#mfee').value)});await load()});
const delMaj=act(async id=>{if(!confirm('Delete this major?'))return;await api('/admin/majors/'+id,{method:'DELETE'});await load()});

act(async()=>{U=await guard('admin');if(U)await load()})();
