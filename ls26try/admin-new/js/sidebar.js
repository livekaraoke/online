/* Copyright © 2026 LiveSuite. All rights reserved.
 * admin-new/js/sidebar.js — preserved application behaviour and compatibility support.
 * Original notices and functionality retained below. See FUNCTIONS.txt.
 */
(function () {
  const sidebarScriptUrl = document.currentScript?.src || "";
  const sidebarAdminBase = sidebarScriptUrl ? new URL("../", sidebarScriptUrl) : new URL("./", location.href);
  const sidebarIncludeUrl = new URL("includes/sidebar.html?v=20261211-kitchenvault-v2", sidebarAdminBase);
  window.__ls26SidebarAdminBase = sidebarAdminBase.href;
  const adminUrl = path => new URL(path, sidebarAdminBase).href;

  let sidebarRequestsUnsub = null;
  let sidebarActiveSessionId = "";
  let sidebarRequestsGeneration = 0;
  let sidebarSessionUnsub = null;
  let sidebarRunOrderUnsub = null;
  let sidebarRunOrderData = {};
  let sidebarEnquiriesUnsub = null;
  let sidebarProfileUnsub = null;

  const typeCacheKey='ls26:eventTypeColours:v1';
  function applyTypeColours(root,colors){
    for(const [key,type]of Object.entries({'live-karaoke':'Live Karaoke','billy-lee':'Solo',roxanna:'Roxanna'})){
      const button=root.querySelector(`[data-sidebar-brand-toggle="${key}"]`),colour=colors?.[type];
      if(!button)continue;
      button.style.borderRadius='8px';button.style.padding='12px';button.style.margin='8px 0';
      button.style.setProperty('background','var(--ls-panel,#142533)','important');button.style.setProperty('color','var(--ls-text,#eef6fa)','important');
      button.querySelector('.suite-section-chevron')?.style.setProperty('color','inherit');
      if(!/^#[0-9a-f]{6}$/i.test(colour||''))continue;
      const rgb=[1,3,5].map(i=>parseInt(colour.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
      const light=.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
      button.style.setProperty('background',colour,'important');button.style.setProperty('color',light>.179?'#000000':'#ffffff','important');
    }
  }
  async function loadTypeColours(root){
    try{const cached=JSON.parse(localStorage.getItem(typeCacheKey)||'null');if(cached){applyTypeColours(root,cached.colors);if(Date.now()-cached.at<300000)return;}}catch(_){}
    try{if(!window.LK?.db)return;const snap=await LK.db.collection('karaokeControl').doc('eventTypes').get();const colors=snap.exists?snap.data().colors||{}:{};cacheTypeColours(colors);applyTypeColours(root,colors);}catch(_){/* Current theme/cache remains usable offline. */}
  }
  function cacheTypeColours(colors){try{localStorage.setItem(typeCacheKey,JSON.stringify({at:Date.now(),colors}));}catch(_){}applyTypeColours(document,colors);}
  window.addEventListener('ls26:event-types',event=>cacheTypeColours(event.detail.colors));
  window.addEventListener('storage',event=>{if(event.key===typeCacheKey)try{applyTypeColours(document,JSON.parse(event.newValue).colors);}catch(_){}});
  function $(id) {
    return document.getElementById(id);
  }


  function setSidebarBrandOpen(root, key) {
    root.querySelectorAll("[data-sidebar-brand]").forEach(section => {
      const sectionKey = section.dataset.sidebarBrand || "";
      const button = section.querySelector("[data-sidebar-brand-toggle]");
      const panel = section.querySelector(".suite-collapsible-panel");
      const chevron = button?.querySelector(".suite-section-chevron");
      const open = sectionKey === key;

      if (button) {
        button.setAttribute("aria-expanded", open ? "true" : "false");
        button.classList.toggle("is-open", open);
      }
      if (panel) panel.hidden = !open;
      if (chevron) chevron.textContent = open ? "▾" : "›";
    });
  }

  function setSidebarAdvancedOpen(root, open) {
    const button = root.querySelector("[data-sidebar-advanced-toggle]");
    const panel = root.querySelector("#sidebarAdvancedPanel");
    const chevron = root.querySelector("[data-sidebar-advanced-chevron]");
    if (!button || !panel) return;

    button.setAttribute("aria-expanded", open ? "true" : "false");
    panel.hidden = !open;
    if (chevron) chevron.textContent = open ? "▾" : "›";
  }

  function bindSidebarDisclosureControls(root) {
    root.querySelectorAll("[data-sidebar-brand-toggle]").forEach(button => {
      button.addEventListener("click", () => {
        const key = button.dataset.sidebarBrandToggle || "";
        if (key) setSidebarBrandOpen(root, key);
      });
    });

    setSidebarBrandOpen(root, "live-karaoke");

    const advanced = root.querySelector("[data-sidebar-advanced-toggle]");
    if (advanced) {
      advanced.addEventListener("click", () => {
        setSidebarAdvancedOpen(root, advanced.getAttribute("aria-expanded") !== "true");
      });
    }
    setSidebarAdvancedOpen(root, false);
  }

  function revealActiveSidebarDisclosure(root) {
    const advancedPanel = root.querySelector("#sidebarAdvancedPanel");
    if (advancedPanel?.querySelector(".active")) {
      setSidebarAdvancedOpen(root, true);
    }

    root.querySelectorAll("[data-sidebar-brand]").forEach(section => {
      if (!section.querySelector(".active")) return;
      const key = section.dataset.sidebarBrand || "";
      if (key) setSidebarBrandOpen(root, key);
    });
  }

  function updateSidebarCopyrightYear(root) {
    const year = root.querySelector("[data-sidebar-current-year]");
    if (year) year.textContent = String(new Date().getFullYear());
  }

  function updateSidebarAppVersion(root = document) {
    const label = root.querySelector?.("[data-sidebar-app-version]");
    if (!label) return;
    const value = String(window.LS26Settings?.get?.().appVersion || "3.1.55").trim();
    label.textContent = "v" + (/^\d\.\d\.\d{2}$/.test(value) ? value : "3.1.55");
  }

  let sidebarLoading=null;
  async function loadSidebar(){const target=$("sidebarContainer");if(!target||target.dataset.sidebarMounted==="true")return;if(sidebarLoading)return sidebarLoading;sidebarLoading=mountSidebar(target).finally(()=>{sidebarLoading=null;});return sidebarLoading;}
  async function mountSidebar(target) {

    try {
      const response = await fetch(sidebarIncludeUrl, { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Sidebar request failed: ${response.status}`);
      }

      target.innerHTML = await response.text();
      // Preserve the household shortcut if a previously cached sidebar include is returned.
      if (!target.querySelector('[data-sidebar-nav="kitchenvault"]')) {
        const notes = target.querySelector('[data-sidebar-nav="notes"]');
        if (notes) notes.insertAdjacentHTML('beforebegin', "<a href=\"https://livesuite.livekaraoke.eu/app/kitchenvault/\" data-sidebar-nav=\"kitchenvault\" title=\"KitchenVault\"><span class=\"suite-nav-icon\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M3 11h18a9 9 0 0 1-18 0ZM12 3v4M7 4v3M17 4v3M6 22h12\"/></svg></span><span class=\"suite-nav-label\">KitchenVault</span><span class=\"suite-nav-chevron\">›</span></a>");
      }
      bindSidebarDisclosureControls(target);
      updateSidebarCopyrightYear(target);
      updateSidebarAppVersion(target);

      target.querySelectorAll("a[href]").forEach(link => {
        const href = link.getAttribute("href") || "";
        if (!href || href.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(href)) return;
        link.href = new URL(href, sidebarAdminBase).href;
      });

      // Dashboard-section links stay visible and consistent on every Admin
      // page. On the dashboard they scroll smoothly; elsewhere their normal
      // href routes back to the correct panel.
      target.querySelectorAll("a[data-sidebar-admin-section]").forEach(link => {
        link.addEventListener("click", event => {
          const id = link.dataset.sidebarAdminSection;
          if (!id || !document.getElementById(id)) return;
          event.preventDefault();
          scrollToAdminSection(id);
        });
      });

      void loadTypeColours(target);
      highlightCurrentPage();
      revealActiveSidebarDisclosure(target);
      if(!window.LS26SidebarAddon){await new Promise(resolve=>{const el=document.createElement('script');el.src=new URL('js/live-karaoke-sidebar-addon.js?v=20261203-public-links-v1',sidebarAdminBase).href;el.onload=el.onerror=resolve;document.head.append(el);});}
      window.LS26SidebarAddon?.rebuild?.();
      window.dispatchEvent(new CustomEvent('ls26:sidebar-ready'));
      target.dataset.sidebarMounted='true';
      if(!document.getElementById('ls26SidebarIdentityCSS')){const style=document.createElement('link');style.id='ls26SidebarIdentityCSS';style.rel='stylesheet';style.href=new URL('css/sidebar-identity.css?v=20261203-profile-v2',sidebarAdminBase).href;document.head.append(style);}
      bindSidebarProfile();

      if (window.LK?.state?.currentUserProfile && window.LK?.profile?.applyProfileToDashboard) LK.profile.applyProfileToDashboard();

      // DB Logs and Analytics intentionally avoid the operational sidebar
      // listeners. Analytics still gets the normal user profile listener so
      // the name, role and profile photo match the rest of LiveSuite.
      if (!isLowReadSidebarPage()) {
        listenSidebarSongRequests();
        listenSidebarEnquiries();
        listenSidebarLiveSession();
        listenSidebarRunOrder();
      }
    } catch (error) {
      console.error("Could not load admin sidebar:", error);
    }
  }

  function currentSidebarPage() {
    const page=(location.pathname.replace(/\/+$/,"").split("/").pop()||"admin").toLowerCase();return page.endsWith(".html")?page:page+".html";
  }

  function isDbLogsPage() {
    return currentSidebarPage() === "db-logs.html";
  }

  function isLowReadSidebarPage() {
    const page = currentSidebarPage();
    return page === "db-logs.html" || page === "analytics-reports.html" || page === "prompter-remote.html" || page === "database-manager.html";
  }

  // All admin surfaces use the same display profile. Cache is scoped to
  // Firebase project and account; it is not used for authorization.
  function profileCacheKey(user){
    const project=window.firebase?.app?.()?.options?.projectId;
    return project&&user?.uid?'ls26:sidebar-profile:v1:'+project+':'+user.uid:null;
  }
  function readSidebarProfile(user){
    try{const key=profileCacheKey(user),entry=key&&JSON.parse(localStorage.getItem(key)||'null');return entry&&Date.now()-entry.at>=0&&Date.now()-entry.at<15*60000?entry.profile:null;}catch(_){return null;}
  }
  function applySidebarProfile(user,profile={},cache=false){
    if(!user)return;
    const auth=window.LK?.auth||window.firebase?.auth?.();
    if(auth?.currentUser?.uid!==user.uid)return;
    const name=String(profile.displayName||user.displayName||'Admin').trim()||'Admin';
    const displayName=name.includes('@')&&name.toLowerCase()===String(user.email||'').toLowerCase()?'Admin':name;
    const photo=String(profile.photoURL??user.photoURL??'').trim();
    const role=String(profile.role||'Admin');
    if(cache)try{const key=profileCacheKey(user);if(key)localStorage.setItem(key,JSON.stringify({at:Date.now(),profile:{displayName:name,photoURL:photo,role}}));}catch(_){}
    const nameEl=$('adminUserName'),roleEl=$('adminUserRole'),img=$('sidebarProfileImg'),fallback=$('sidebarProfileFallback');
    if(nameEl){nameEl.textContent=displayName;nameEl.title=displayName;}
    if(roleEl)roleEl.textContent=role;
    if(img&&fallback){
      const showFallback=()=>{img.hidden=true;img.style.display='none';fallback.hidden=false;fallback.style.display='grid';};
      img.onerror=showFallback;
      if(photo){img.hidden=false;fallback.hidden=true;fallback.style.display='none';img.style.display='block';if(img.getAttribute('src')!==photo)img.src=photo;}
      else{img.removeAttribute('src');showFallback();}
    }
  }
  function bindSidebarProfile(){
    const auth=window.LK?.auth||window.firebase?.auth?.(),db=window.LK?.db||window.firebase?.firestore?.();
    if(!auth||!db)return;
    let generation=0;
    const applyUser=user=>{
      const token=++generation;
      sidebarProfileUnsub?.();sidebarProfileUnsub=null;
      if(!user){
        const name=$('adminUserName'),role=$('adminUserRole'),img=$('sidebarProfileImg'),fallback=$('sidebarProfileFallback');
        if(name){name.textContent='Admin';name.removeAttribute('title');}if(role)role.textContent='';
        if(img){img.hidden=true;img.removeAttribute('src');img.style.display='none';}if(fallback){fallback.hidden=false;fallback.style.display='grid';}return;
      }
      const cached=readSidebarProfile(user);
      applySidebarProfile(user,cached||{});
      const apply=snap=>{if(token===generation&&auth.currentUser?.uid===user.uid)applySidebarProfile(user,snap.exists?snap.data()||{}:{},true);};
      const fail=error=>console.warn('Could not load sidebar profile:',error);
      const ref=db.collection('userProfiles').doc(user.uid);
      if(isLowReadSidebarPage()){if(!cached)void ref.get().then(apply,fail);}
      else sidebarProfileUnsub=ref.onSnapshot(apply,fail);
    };
    const stop=auth.onAuthStateChanged(applyUser);
    window.addEventListener('pagehide',()=>{generation++;sidebarProfileUnsub?.();sidebarProfileUnsub=null;stop?.();},{once:true});
  }

  function highlightCurrentPage() {
    const page = location.pathname.split("/").pop() || "admin.html";

    document.querySelectorAll(".suite-nav a, .suite-nav button").forEach(item => {
      item.classList.remove("active");
    });

    document.querySelectorAll(".suite-nav a:not([data-sidebar-admin-section])").forEach(link => {
      const href = (link.getAttribute("href") || "")
        .split("?")[0]
        .split("#")[0]
        .split("/")
        .pop();

      if (href === page) {
        link.classList.add("active");
      }
    });

    if (page === "admin.html" || page === "") {
      const hash = location.hash || "";

      if (hash === "#sessionPanel") {
        setActiveAdminSection("sessionPanel");
      } else if (hash === "#requestsPanel") {
        setActiveAdminSection("requestsPanel");
      } else if (hash === "#runOrderPanel") {
        setActiveAdminSection("runOrderPanel");
      } else if (hash === "#membersPanel") {
        setActiveAdminSection("membersPanel");
      } else if (hash === "#consolePanel") {
        setActiveAdminSection("consolePanel");
      } else {
        document
          .querySelector('[data-sidebar-nav="dashboard"]')
          ?.classList.add("active");
      }
    }
  }

  function setActiveAdminSection(id) {
    document
      .querySelectorAll("[data-sidebar-admin-section]")
      .forEach(button => button.classList.remove("active"));

    document
      .querySelector(`[data-sidebar-admin-section="${id}"]`)
      ?.classList.add("active");
  }

  function scrollToAdminSection(id) {
    const el = document.getElementById(id);

    // If the user is on another admin page, route back to the dashboard first.
    if (!el) {
      window.location.href = adminUrl(`admin.html#${encodeURIComponent(id)}`);
      return;
    }

    setActiveAdminSection(id);

    history.replaceState(
      null,
      "",
      `${location.pathname}${location.search}#${id}`
    );

    el.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  }

  function toggleMembersPanel() {
    const panel = $("membersPanel");
    const btn = $("membersToggleBtn");

    if (!panel || !btn) return;

    panel.classList.toggle("collapsed");

    btn.innerText = panel.classList.contains("collapsed")
      ? "▼ Expand"
      : "▲ Collapse";
  }

  function listenSidebarSongRequests(sessionId = sidebarActiveSessionId) {
    const badge = $("sidebarRequestBadge");
    const box = $("sidebarSongRequests");

    if (!window.LK?.db) return;

    if (sidebarRequestsUnsub) {
      sidebarRequestsUnsub();
      sidebarRequestsUnsub = null;
    }

    const generation = ++sidebarRequestsGeneration;
    if (badge) { badge.textContent = "0"; badge.classList.add("hidden"); }
    if (box) box.innerHTML = "";
    if (!sessionId) return;

    sidebarRequestsUnsub = LK.db
      .collection("publicSongRequests")
      .where("sessionId", "==", sessionId)
      .onSnapshot(snapshot => {
        if (generation !== sidebarRequestsGeneration) return;
        const pending = snapshot.docs.filter(doc => {
          const data=doc.data()||{};
          const status = String(data.status || "").toLowerCase();
          if(!status || ["pending", "waiting", "active"].includes(status))return true;
          return status==="cancelled" && data.cancelledDismissedByHost!==true;
        });
        const count = pending.length;

        if (badge) {
          badge.textContent = String(count);
          badge.classList.toggle("hidden", count === 0);
        }

        // Preserve the old hidden request list so any existing code relying
        // on it still works, but keep it out of the visible navigation.
        if (box) {
          box.innerHTML = "";

          pending.forEach(doc => {
            const req = { id: doc.id, ...doc.data() };

            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "sidebar-request-item";

            const title = req.songTitle || req.title || "Untitled";
            const artist = req.artist || req.songArtist || "";

            btn.innerHTML = `
              ${escapeHTML(title)}
              <span>${escapeHTML(ArtistNames.display(artist))}</span>
            `;

            btn.onclick = () => {
              const songId = req.songId || req.lyricsId || "";
              if (!songId) return;

              window.location.href = adminUrl(
                `../host/lyricview.html?id=${encodeURIComponent(songId)}&requestId=${encodeURIComponent(req.id)}`
              );
            };

            box.appendChild(btn);
          });
        }
      }, error => {
        if (generation !== sidebarRequestsGeneration) return;
        if (badge) { badge.textContent = "0"; badge.classList.add("hidden"); }
        if (box) box.innerHTML = "";
        console.warn("Could not load sidebar request count:", error);
      });
  }

  function listenSidebarLiveSession() {
    const badge = $("sidebarLiveNowBadge");

    if (!window.LK?.db) return;

    if (sidebarSessionUnsub) {
      sidebarSessionUnsub();
      sidebarSessionUnsub = null;
    }

    sidebarSessionUnsub = LK.db
      .collection("karaokeControl")
      .doc("currentSession")
      .onSnapshot(doc => {
        const data = doc.exists ? (doc.data() || {}) : {};
        const sessionId = data.active === false ? "" : (data.sessionId || data.activeSessionId || "");
        const isLive = !!sessionId;
        if (sidebarActiveSessionId !== sessionId) {
          sidebarActiveSessionId = sessionId;
          listenSidebarSongRequests(sessionId);
          renderSidebarRunOrderCount();
        }

        if (badge) {
          badge.classList.toggle("hidden", !isLive);
        }
      }, error => {
        sidebarActiveSessionId = "";
        listenSidebarSongRequests("");
        renderSidebarRunOrderCount();
        if (badge) badge.classList.add("hidden");
        console.warn("Could not load sidebar live-session status:", error);
      });
  }

  function isPermissionDenied(error) {
    const code = String(error?.code || "").toLowerCase();
    const message = String(error?.message || "").toLowerCase();
    return code.includes("permission-denied") || message.includes("missing or insufficient permissions");
  }

  function listenSidebarEnquiries() {
    const badge = $("sidebarEnquiryBadge");
    if (!window.LK?.db) return;

    if (sidebarEnquiriesUnsub) {
      sidebarEnquiriesUnsub();
      sidebarEnquiriesUnsub = null;
    }

    sidebarEnquiriesUnsub = LK.db
      .collection("bookingEnquiries")
      .where("status", "==", "pending")
      .onSnapshot(snapshot => {
        const count = snapshot.size;
        if (badge) {
          badge.textContent = String(count);
          badge.classList.toggle("hidden", count === 0);
        }
      }, error => {
        if (badge) {
          badge.textContent = "";
          badge.classList.add("hidden");
        }

        // bookingEnquiries was added after the legacy Firebase project.
        // A legacy ruleset may legitimately deny this optional badge.
        // Do not turn that into an uncaught/noisy admin-console error.
        if (isPermissionDenied(error)) {
          console.info("Sidebar enquiry badge unavailable on this Firebase ruleset.");
          return;
        }

        console.warn("Could not load enquiry count:", error);
      });
  }

  function renderSidebarRunOrderCount() {
    const badge = $("sidebarRunOrderBadge");
    if (!badge) return;
    const data = sidebarRunOrderData;
    const terminal = new Set(["played","completed","finished","abandoned","left","deleted","deletedbyhost","declined"]);
    const items = sidebarActiveSessionId && data.sessionId === sidebarActiveSessionId && Array.isArray(data.items) ? data.items : [];
    const count = items.filter(item => !terminal.has(String(item.status || "").toLowerCase())).length;
    badge.textContent = String(count);
    badge.classList.toggle("hidden", count === 0);
  }

  function listenSidebarRunOrder() {
    const badge = $("sidebarRunOrderBadge");

    if (!window.LK?.db) return;

    if (sidebarRunOrderUnsub) {
      sidebarRunOrderUnsub();
      sidebarRunOrderUnsub = null;
    }

    sidebarRunOrderUnsub = LK.db
      .collection("karaokeControl")
      .doc("runOrder")
      .onSnapshot(doc => {
        sidebarRunOrderData = doc.exists ? (doc.data() || {}) : {};
        renderSidebarRunOrderCount();
      }, error => {
        console.warn("Could not load sidebar Run Order count:", error);
      });
  }

  function escapeHTML(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  window.addEventListener("ls26:settings-applied", () => {
    const target = $("sidebarContainer");
    if (target) updateSidebarAppVersion(target);
  });

  window.LK = window.LK || {};

  LK.sidebar = {
    loadSidebar,
    applySidebarProfile,
    highlightCurrentPage,
    toggleMembersPanel,
    listenSidebarSongRequests,
    listenSidebarEnquiries,
    listenSidebarLiveSession,
    listenSidebarRunOrder,
    listenSidebarEnquiries
  };

  const standalonePages=new Set(["db-logs.html","database-manager.html","live-karaoke-website-settings.html","roxanna-website-settings.html"]);
  function mountStandaloneSidebar(){
    if(!standalonePages.has(currentSidebarPage())||!$("sidebarContainer"))return;
    if(typeof window.adminLogout!=="function")window.adminLogout=async()=>{await window.LK?.auth?.signOut();location.href=adminUrl("admin.html");};
    const auth=window.LK?.auth;
    if(currentSidebarPage()==="database-manager.html"){void loadSidebar();return;}
    if(auth)auth.onAuthStateChanged(user=>{if(user)void loadSidebar();});
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mountStandaloneSidebar,{once:true});else mountStandaloneSidebar();
  window.scrollToAdminSection = scrollToAdminSection;
  window.toggleMembersPanel = toggleMembersPanel;
})();
