(() => {
  const sessionId = document.cookie.match(/(?:^|;\s*)ne_sid=([a-f0-9-]{20,64})/i)?.[1];
  if (!sessionId || location.pathname.startsWith("/analytics")) return;

  const send = (event) => {
    const body = JSON.stringify({ event, sessionId, path: location.pathname, referrer: document.referrer });
    fetch("/api/track", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      keepalive: true,
      credentials: "same-origin",
    }).catch(() => {});
  };

  send("page_view");
  const forms = [...document.querySelectorAll("form")];
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && !entry.target.dataset.neFormSeen) {
          entry.target.dataset.neFormSeen = "1";
          send("form_view");
        }
      }
    });
    forms.forEach((form) => observer.observe(form));
  }
  forms.forEach((form) => form.addEventListener("submit", () => send("form_submit"), { capture: true }));
})();
