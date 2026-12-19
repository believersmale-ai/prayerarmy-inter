/* Progressive admin workspace: presentation only; all actions delegate to existing navigation. */
(()=>{
 const dashboard=document.getElementById('view-dashboard'),body=document.getElementById('dash-body');
 const form=document.getElementById('settings-form'),save=document.getElementById('btn-save-all');
 if(!dashboard||!body||!form||!save)return;
 const intro=document.createElement('div');intro.className='ux-dashboard-intro';
 const shortcuts=document.createElement('div');shortcuts.className='ux-dashboard-shortcuts';
 const more=document.createElement('details');more.className='ux-more-actions';more.hidden=true;
 const moreLabel=document.createElement('summary');moreLabel.textContent='More website tools';
 const secondary=document.createElement('div');secondary.className='ux-dashboard-shortcuts';
 more.append(moreLabel,secondary);
 const available=target=>Boolean(target && !target.disabled && !target.closest('[hidden],[inert],[aria-hidden=true]') && getComputedStyle(target).display!=='none');
 const tasks=[['✎','Edit website','view-quick-edit','Update pages, text and photos'],['📡','Manage livestream','view-live','Update broadcast details'],['📖','Sermons & videos','view-messages','Manage messages'],['📅','Events & programs','view-events','Edit upcoming services'],['📣','Announcements','view-announcements','Publish church news'],['📁','Media library','view-media','Upload and organize files'],['👥','Member approvals','view-team','Review membership tools']];
 tasks.forEach(([icon,name,view,description])=>{
   const b=document.createElement('button');b.type='button';b.className='ux-task';b.dataset.view=view;b.hidden=true;
   const symbol=document.createElement('span');symbol.className='ux-task-icon';symbol.setAttribute('aria-hidden','true');symbol.textContent=icon;
   const text=document.createElement('span');text.className='ux-task-text';
   const strong=document.createElement('strong');strong.textContent=name;
   const small=document.createElement('small');small.textContent=description;
   text.append(strong,small);
   const arrow=document.createElement('span');arrow.className='ux-task-arrow';arrow.setAttribute('aria-hidden','true');arrow.textContent='›';
   b.append(symbol,text,arrow);
   b.addEventListener('click',()=>{
     const target=document.querySelector('.sidebar-btn[data-view="'+view+'"]');
     if(available(target))target.click();
   });
   (['view-quick-edit','view-live','view-events'].includes(view)?shortcuts:secondary).append(b);
 });
 const churchTask=document.createElement('a');churchTask.className='ux-task';churchTask.href='/church';churchTask.hidden=true;
 const churchText=document.createElement('span');churchText.className='ux-task-text';const churchTitle=document.createElement('strong');churchTitle.textContent='Church management';const churchDescription=document.createElement('small');churchDescription.textContent='People, groups, volunteers and member check-in';churchText.append(churchTitle,churchDescription);churchTask.append(churchText);shortcuts.prepend(churchTask);
 const syncActions=()=>{
   churchTask.hidden=!available(document.getElementById('church-management-link'));
   intro.querySelectorAll('.ux-task[data-view]').forEach(b=>{
     const target=document.querySelector('.sidebar-btn[data-view="'+b.dataset.view+'"]');
     b.hidden=!available(target);
   });
   more.hidden = !Array.from(secondary.children).some(task => !task.hidden);
   title.hidden = !Array.from(shortcuts.children).some(task => !task.hidden);
   intro.hidden = title.hidden && more.hidden;
 };
 document.addEventListener('pai:admin-ready',syncActions);
 const navObserver=new MutationObserver(syncActions);
 document.querySelectorAll('.sidebar-btn[data-view],#church-management-link').forEach(el=>navObserver.observe(el,{attributes:true,attributeFilter:['hidden','style','class','disabled','aria-hidden']}));
 const title=document.createElement('h3');title.className='ux-section-title';title.textContent='Quick actions';
 const note=document.createElement('p');note.className='ux-dashboard-note';note.textContent='Changes are published when you save. Review your edits before publishing.';
 intro.append(title,shortcuts,more,note);
 body.before(intro);
 syncActions();
 const metricsTitle=document.createElement('h3');metricsTitle.className='ux-section-title';metricsTitle.textContent='Church activity';
 body.before(metricsTitle);
 const saveState=document.createElement('span');saveState.id='ux-save-state';saveState.className='ux-save-state';saveState.setAttribute('role','status');saveState.setAttribute('aria-live','polite');saveState.textContent='No edits yet';
 save.parentNode.insertBefore(saveState,save);
 let dirty=false,saving=false,editVersion=0,savingVersion=0;
 const setState=(state)=>{
   saveState.dataset.state=state;
   saveState.textContent=state==='dirty'?'● Unsaved edits':state==='saving'?'◌ Saving…':state==='saved'?'✓ Changes saved':state==='error'?'! Save failed — retry':'No edits yet';
 };
 const markDirty=(e)=>{
   if(!e.target.closest('#settings-form'))return;
   if(e.target.matches('button,[type="file"],[type="submit"]'))return;
   dirty=true;editVersion++;if(!saving)setState('dirty');
 };
 form.addEventListener('input',markDirty);
 form.addEventListener('change',markDirty);
 document.addEventListener('pai:settings-save',e=>{
   const state=e.detail?.state;
   if(state==='saving'){saving=true;savingVersion=editVersion;setState('saving');}
   if(state==='saved'){saving=false;dirty=editVersion!==savingVersion;setState(dirty?'dirty':'saved');}
   if(state==='error'){saving=false;dirty=true;setState('error');}
 });
 window.addEventListener('beforeunload',e=>{
   if(!dirty)return;
   e.preventDefault();
   e.returnValue='';
 });
})();
