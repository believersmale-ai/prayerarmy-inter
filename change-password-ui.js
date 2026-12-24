(() => {
'use strict';
const byId=id=>document.getElementById(id), form=byId('change'), status=byId('status'), error=byId('error');
(async()=>{try{
const response=await fetch('/api/public/me',{cache:'no-store',credentials:'same-origin'});
const result=await response.json();
if(!response.ok||!result.account?.roles?.some(role=>role==='member'||role==='student')) {status.textContent='Sign in to your member or student account first.';return;}
form.hidden=false;status.textContent='Changing your password signs you out on every device.';
}catch{status.textContent='Could not verify your account. Try again.';}})();
form.onsubmit=async e=>{e.preventDefault();error.textContent='';
const button=form.querySelector('button'),password=byId('new-password').value,currentPassword=byId('current').value;
if(password!==byId('confirm').value){error.textContent='The passwords do not match.';return;}
button.disabled=true;
try{const response=await fetch('/api/public/password-change',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({password,currentPassword})});
const result=await response.json();if(!response.ok)throw new Error(result.error||'Unable to change password.');
form.reset();form.hidden=true;status.textContent='Password changed. Sign in again using your new password.';
}catch(e){error.textContent=e.message;}finally{button.disabled=false;}
};
})();
