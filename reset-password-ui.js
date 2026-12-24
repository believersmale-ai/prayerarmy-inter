(() => {
  "use strict";
  const get = id => document.getElementById(id);
  const notice = get("notice"), issue = get("issue");
  const request = get("request"), complete = get("complete");
  let token="", supplied=null, available=null;
  function capture() {
    supplied = new URLSearchParams(location.hash.slice(1)).get("token");
    token = /^[A-Za-z0-9_-]{43}$/.test(supplied || "") ? supplied : "";
    // Remove both valid and malformed secrets without a new navigation.
    if(location.hash) history.replaceState(null,"",location.pathname);
  }
  function show() {
    if (available === null) return;
    request.hidden = !available || Boolean(token);
    complete.hidden = !available || !token;
    if (!available) notice.textContent="Online password reset is unavailable. Contact Church Management or Academy support.";
    else if (token) notice.textContent="Set a new password. Other devices will be signed out.";
    else notice.textContent=supplied ? "This reset link is invalid. You can request a new one." :
      "Enter the verified email address used for your Member or Academy student account.";
  }
  capture();
  addEventListener("hashchange", () => {
    if (!location.hash) return;
    capture(); request.reset(); complete.reset(); issue.textContent=""; show();
  });
  async function send(path, body) {
    const response = await fetch("/api/public/password-reset/" + path, {
      method:"POST", cache:"no-store", credentials:"same-origin",
      referrerPolicy:"no-referrer", headers:{"Content-Type":"application/json"},
      body:JSON.stringify(body),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "This request could not be completed. Try again shortly.");
    return result;
  }
  async function start() {
    try {
      const response = await fetch("/api/public/password-reset/status", {cache:"no-store",referrerPolicy:"no-referrer"});
      const data = response.ok ? await response.json() : {};
      available = data.available === true;
      show();
    } catch { notice.textContent="Could not verify availability. Please try again shortly."; }
  }
  request.onsubmit = async event => {
    event.preventDefault();
    const button=request.querySelector("button");
    button.disabled=true;issue.textContent="";
    try {
      const result=await send("request",{email:get("email").value});
      if (!token) { notice.textContent=result.message; request.reset(); request.hidden=true; }
    } catch(e) { issue.textContent=e.message; }
    finally { button.disabled=false; }
  };
  complete.onsubmit = async event => {
    event.preventDefault();
    if (!token) return;
    const password=get("password").value;
    if (password!==get("confirmation").value){ issue.textContent="The two passwords do not match.";return; }
    const button=complete.querySelector("button");
    button.disabled=true;issue.textContent="";
    try {
      await send("complete",{token,password});
      token="";complete.reset();complete.hidden=true;
      notice.textContent="Password changed. Use the new password to sign in.";
    } catch(e) {
      issue.textContent=e.message;
      if (e.message.startsWith("This reset link")) {
        token="";complete.reset();complete.hidden=true;request.hidden=false;
      }
    } finally { button.disabled=false; }
  };
  start();
})();
