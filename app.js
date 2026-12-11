(() => {
  "use strict";

  const CONFIG = window.YEWON_CONFIG || {
    adminId: "viva21",
    adminPw: "yewon4441#",
    defaults: {
      title: "예원문자시스템 안내",
      imageDataUrl: "",
      videoUrl: "",
      videoButtonLabel: "동영상 보러가기",
    },
  };

  const IS_LOCAL_FILE = window.location.protocol === "file:";
  const API_ENDPOINT = "/api/content";

  const SESSION_KEY = "yewon_sms_admin_session_v2";
  const STORAGE_KEY = "yewon_sms_content_v1";
  const DB_NAME = "YewonMessageSystemDB";
  const DB_VERSION = 1;
  const STORE_NAME = "content";
  const RECORD_KEY = "main";

  // Views
  const userView = document.getElementById("userView");
  const adminView = document.getElementById("adminView");

  // User Mode Elements
  const adminEntryBtn = document.getElementById("adminEntryBtn");
  const adminEntryIcon = document.getElementById("adminEntryIcon");
  const adminEntryLabel = document.getElementById("adminEntryLabel");
  const displayTitle = document.getElementById("displayTitle");
  const displayImage = document.getElementById("displayImage");
  const portraitFrame = document.querySelector(".portrait-frame");
  const imagePlaceholder = document.getElementById("imagePlaceholder");
  const videoLinkBtn = document.getElementById("videoLinkBtn");
  const videoBtnText = document.getElementById("videoBtnText");

  // Admin Mode Elements
  const backToUserBtn = document.getElementById("backToUserBtn");
  const logoutBtn = document.getElementById("logoutBtn");
  const cancelAdminBtn = document.getElementById("cancelAdminBtn");
  const adminForm = document.getElementById("adminForm");
  const adminTitleInput = document.getElementById("adminTitleInput");
  const adminImageInput = document.getElementById("adminImageInput");
  const dropZone = document.getElementById("dropZone");
  const adminImagePreview = document.getElementById("adminImagePreview");
  const adminPreviewEmpty = document.getElementById("adminPreviewEmpty");
  const selectedFileName = document.getElementById("selectedFileName");
  const removeImageBtn = document.getElementById("removeImageBtn");
  const adminVideoInput = document.getElementById("adminVideoInput");
  const testVideoUrlBtn = document.getElementById("testVideoUrlBtn");
  const adminError = document.getElementById("adminError");
  const saveAdminBtn = document.getElementById("saveAdminBtn");

  // Admin Login Modal Elements
  const adminLoginModal = document.getElementById("adminLoginModal");
  const closeLoginModalBtn = document.getElementById("closeLoginModalBtn");
  const loginForm = document.getElementById("loginForm");
  const loginIdInput = document.getElementById("loginId");
  const loginPwInput = document.getElementById("loginPw");
  const togglePwBtn = document.getElementById("togglePwBtn");
  const eyeIcon = document.getElementById("eyeIcon");
  const loginError = document.getElementById("loginError");

  const toastEl = document.getElementById("toast");

  // App State
  let adminSession = null; // { id, pw }
  let isCloudConfigured = !IS_LOCAL_FILE;
  let currentContent = {
    title: CONFIG.defaults.title,
    imageUrl: CONFIG.defaults.imageDataUrl || "",
    imageName: "",
    videoUrl: CONFIG.defaults.videoUrl,
  };

  // Draft state inside Admin Mode
  let draftImageAction = "keep"; // "keep" | "upload" | "remove"
  let draftImageSrc = "";
  let draftImageName = "";
  let toastTimer = null;

  /* =========================================================
     Local Fallback Storage (file:// 미리보기 전용)
     ========================================================= */
  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      try {
        const request = window.indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      } catch (err) {
        reject(err);
      }
    });
  }

  async function saveToLocalFallback(data) {
    let saved = false;
    try {
      const db = await openDatabase();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(data, RECORD_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      saved = true;
    } catch (_) {}

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      saved = true;
    } catch (_) {}

    if (!saved) {
      throw new Error("로컬 저장소에 데이터를 저장하지 못했습니다.");
    }
  }

  async function loadFromLocalFallback() {
    try {
      const db = await openDatabase();
      const result = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(RECORD_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      db.close();
      if (result && typeof result === "object") {
        return result;
      }
    } catch (_) {}

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}

    return null;
  }

  /* =========================================================
     Cloud API Layer (Vercel Functions + Vercel Blob)
     ========================================================= */
  async function fetchCloudContent() {
    const res = await fetch(API_ENDPOINT, {
      method: "GET",
      cache: "no-store",
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error((data && data.error) || "서버에서 데이터를 불러오지 못했습니다.");
    }

    isCloudConfigured = Boolean(data && data.configured);
    return data && data.content ? data.content : null;
  }

  async function saveCloudContent(payload) {
    const res = await fetch(API_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(
        (data && data.error) || `저장에 실패했습니다. (HTTP ${res.status})`
      );
    }

    isCloudConfigured = true;
    return data.content;
  }

  /* =========================================================
     Helpers
     ========================================================= */
  function showToast(message) {
    if (toastTimer) {
      clearTimeout(toastTimer);
    }
    toastEl.textContent = message;
    toastEl.hidden = false;
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2800);
  }

  function normalizeVideoUrl(raw) {
    const trimmed = (raw || "").trim();
    if (!trimmed) return "";

    const withProtocol = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;

    try {
      const parsed = new URL(withProtocol);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return null;
      }
      if (!parsed.hostname || !parsed.hostname.includes(".")) {
        return null;
      }
      return parsed.href;
    } catch (_) {
      return null;
    }
  }

  function processImageFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith("image/")) {
        reject(new Error("이미지 파일(JPG, PNG, WEBP 등)만 업로드할 수 있습니다."));
        return;
      }

      const reader = new FileReader();
      reader.onerror = () => reject(new Error("이미지 파일을 읽지 못했습니다."));
      reader.onload = () => {
        const originalDataUrl = reader.result;
        const img = new Image();
        img.onerror = () => reject(new Error("올바른 이미지 파일이 아닙니다."));
        img.onload = () => {
          // 스마트폰 고화질(FHD 세로 1080x1920) 기준 최적화 (빠른 로딩 + 서버 용량 제한 준수)
          const MAX_WIDTH = 1080;
          const MAX_HEIGHT = 1920;
          let targetW = img.naturalWidth;
          let targetH = img.naturalHeight;

          if (targetW > MAX_WIDTH || targetH > MAX_HEIGHT) {
            const ratio = Math.min(MAX_WIDTH / targetW, MAX_HEIGHT / targetH);
            targetW = Math.round(targetW * ratio);
            targetH = Math.round(targetH * ratio);
          }

          if (
            targetW === img.naturalWidth &&
            targetH === img.naturalHeight &&
            file.size <= 800 * 1024 &&
            /^image\/(jpeg|png|webp)$/i.test(file.type)
          ) {
            resolve(originalDataUrl);
            return;
          }

          try {
            const canvas = document.createElement("canvas");
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, targetW, targetH);
            ctx.drawImage(img, 0, 0, targetW, targetH);

            let compressed = canvas.toDataURL("image/jpeg", 0.86);
            if (compressed.length > 2.8 * 1024 * 1024) {
              compressed = canvas.toDataURL("image/jpeg", 0.72);
            }
            resolve(compressed);
          } catch (_) {
            resolve(originalDataUrl);
          }
        };
        img.src = originalDataUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  /* =========================================================
     Rendering & Mode Switching
     ========================================================= */
  function isAdminAuthenticated() {
    return Boolean(adminSession && adminSession.id && adminSession.pw);
  }

  function renderUserView() {
    // 1. 제목
    const titleText = (currentContent.title || "").trim() || CONFIG.defaults.title;
    displayTitle.textContent = titleText;

    // 2. 스마트폰 세로 비율 이미지
    if (currentContent.imageUrl) {
      displayImage.src = currentContent.imageUrl;
      displayImage.alt = titleText;
      displayImage.hidden = false;
      imagePlaceholder.hidden = true;
      portraitFrame.classList.remove("is-empty");
    } else {
      displayImage.removeAttribute("src");
      displayImage.hidden = true;
      imagePlaceholder.hidden = false;
      portraitFrame.classList.add("is-empty");
    }

    // 3. 동영상 링크 버튼
    const hasVideo = Boolean(currentContent.videoUrl);
    videoLinkBtn.classList.toggle("is-unset", !hasVideo);
    videoBtnText.textContent = hasVideo
      ? CONFIG.defaults.videoButtonLabel || "동영상 보러가기"
      : "동영상 링크 준비 중";

    // 구석의 관리자 진입 버튼 상태 반영
    const authed = isAdminAuthenticated();
    adminEntryBtn.classList.toggle("is-authenticated", authed);
    adminEntryLabel.textContent = authed ? "관리자 모드" : "관리자";
    adminEntryBtn.title = authed ? "관리자 모드로 이동" : "관리자 로그인";
    adminEntryBtn.setAttribute(
      "aria-label",
      authed ? "관리자 모드로 이동" : "관리자 로그인"
    );
    adminEntryIcon.innerHTML = authed
      ? '<circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>'
      : '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path>';
  }

  function renderAdminPreview() {
    if (draftImageSrc) {
      adminImagePreview.src = draftImageSrc;
      adminImagePreview.hidden = false;
      adminPreviewEmpty.hidden = true;
      selectedFileName.textContent = draftImageName || "등록된 이미지";
      removeImageBtn.hidden = false;
    } else {
      adminImagePreview.removeAttribute("src");
      adminImagePreview.hidden = true;
      adminPreviewEmpty.hidden = false;
      selectedFileName.textContent = "선택된 이미지 없음";
      removeImageBtn.hidden = true;
    }
  }

  function showUserMode() {
    adminView.hidden = true;
    userView.hidden = false;
    renderUserView();
  }

  function showAdminMode() {
    if (!isAdminAuthenticated()) {
      openLoginModal();
      return;
    }

    adminTitleInput.value = currentContent.title || "";
    adminVideoInput.value = currentContent.videoUrl || "";
    draftImageAction = "keep";
    draftImageSrc = currentContent.imageUrl || "";
    draftImageName = currentContent.imageName || (draftImageSrc ? "게시된 이미지" : "");
    adminImageInput.value = "";

    if (!IS_LOCAL_FILE && !isCloudConfigured) {
      adminError.textContent =
        "Vercel Blob 저장소가 아직 연결되지 않았습니다. Vercel 대시보드 → Storage → Blob (Public) 생성·연결 후 재배포해야 다른 기기에서도 보입니다.";
      adminError.hidden = false;
    } else {
      adminError.hidden = true;
    }

    renderAdminPreview();

    userView.hidden = true;
    adminView.hidden = false;
    adminTitleInput.focus();
  }

  /* =========================================================
     Admin Login Modal Controls
     ========================================================= */
  function openLoginModal() {
    loginForm.reset();
    loginError.hidden = true;
    loginPwInput.type = "password";
    eyeIcon.innerHTML =
      '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>';
    adminLoginModal.hidden = false;
    loginIdInput.focus();
  }

  function closeLoginModal() {
    adminLoginModal.hidden = true;
    loginError.hidden = true;
  }

  function setAdminSession(session) {
    adminSession = session;
    try {
      if (session) {
        window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
      } else {
        window.sessionStorage.removeItem(SESSION_KEY);
      }
    } catch (_) {}
  }

  async function handleSelectedFile(file) {
    if (!file) return;
    adminError.hidden = true;
    try {
      const dataUrl = await processImageFile(file);
      draftImageAction = "upload";
      draftImageSrc = dataUrl;
      draftImageName = file.name;
      renderAdminPreview();
    } catch (err) {
      adminError.textContent = err.message || "이미지 처리 중 오류가 발생했습니다.";
      adminError.hidden = false;
    }
  }

  /* =========================================================
     Event Listeners
     ========================================================= */
  adminEntryBtn.addEventListener("click", () => {
    if (isAdminAuthenticated()) {
      showAdminMode();
    } else {
      openLoginModal();
    }
  });

  closeLoginModalBtn.addEventListener("click", closeLoginModal);
  adminLoginModal.addEventListener("click", (e) => {
    if (e.target === adminLoginModal) {
      closeLoginModal();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !adminLoginModal.hidden) {
      closeLoginModal();
    }
  });

  togglePwBtn.addEventListener("click", () => {
    const isHidden = loginPwInput.type === "password";
    loginPwInput.type = isHidden ? "text" : "password";
    eyeIcon.innerHTML = isHidden
      ? '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path><line x1="1" y1="1" x2="23" y2="23"></line>'
      : '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>';
  });

  loginForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const enteredId = loginIdInput.value.trim();
    const enteredPw = loginPwInput.value;

    if (!enteredId || !enteredPw) {
      loginError.textContent = "아이디와 비밀번호를 모두 입력해 주세요.";
      loginError.hidden = false;
      return;
    }

    if (enteredId === CONFIG.adminId && enteredPw === CONFIG.adminPw) {
      setAdminSession({ id: enteredId, pw: enteredPw });
      closeLoginModal();
      showAdminMode();
      showToast("관리자 모드로 전환되었습니다.");
    } else {
      loginError.textContent = "아이디 또는 비밀번호가 일치하지 않습니다.";
      loginError.hidden = false;
      loginPwInput.select();
    }
  });

  videoLinkBtn.addEventListener("click", () => {
    if (!currentContent.videoUrl) {
      showToast("등록된 동영상 링크가 아직 없습니다.");
      return;
    }
    window.open(currentContent.videoUrl, "_blank", "noopener,noreferrer");
  });

  backToUserBtn.addEventListener("click", showUserMode);
  cancelAdminBtn.addEventListener("click", showUserMode);

  logoutBtn.addEventListener("click", () => {
    setAdminSession(null);
    showUserMode();
    showToast("관리자 로그아웃되었습니다.");
  });

  adminImageInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    handleSelectedFile(file);
  });

  ["dragenter", "dragover"].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropZone.classList.add("is-dragover");
    });
  });

  ["dragleave", "drop"].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropZone.classList.remove("is-dragover");
    });
  });

  dropZone.addEventListener("drop", (e) => {
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    handleSelectedFile(file);
  });

  removeImageBtn.addEventListener("click", () => {
    draftImageAction = "remove";
    draftImageSrc = "";
    draftImageName = "";
    adminImageInput.value = "";
    renderAdminPreview();
  });

  testVideoUrlBtn.addEventListener("click", () => {
    const rawUrl = adminVideoInput.value.trim();
    if (!rawUrl) {
      showToast("먼저 동영상 링크를 입력해 주세요.");
      adminVideoInput.focus();
      return;
    }
    const normalized = normalizeVideoUrl(rawUrl);
    if (!normalized) {
      adminError.textContent = "올바른 동영상 주소(URL) 형식을 입력해 주세요. (예: https://youtu.be/...)";
      adminError.hidden = false;
      adminVideoInput.focus();
      return;
    }
    adminError.hidden = true;
    adminVideoInput.value = normalized;
    window.open(normalized, "_blank", "noopener,noreferrer");
  });

  // 관리자 모드 저장 및 게시
  adminForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    adminError.hidden = true;

    const title = adminTitleInput.value.trim();
    if (!title) {
      adminError.textContent = "제목을 입력해 주세요.";
      adminError.hidden = false;
      adminTitleInput.focus();
      return;
    }

    const rawVideoUrl = adminVideoInput.value.trim();
    let normalizedVideoUrl = "";
    if (rawVideoUrl) {
      normalizedVideoUrl = normalizeVideoUrl(rawVideoUrl);
      if (!normalizedVideoUrl) {
        adminError.textContent = "올바른 동영상 링크(URL)를 입력해 주세요. (예: https://www.youtube.com/watch?v=...)";
        adminError.hidden = false;
        adminVideoInput.focus();
        return;
      }
    }

    saveAdminBtn.disabled = true;
    saveAdminBtn.textContent = "저장 중...";

    try {
      if (IS_LOCAL_FILE) {
        // PC에서 index.html을 직접 열었을 때의 로컬 테스트 모드
        const localNext = {
          title,
          imageUrl: draftImageSrc,
          imageName: draftImageName,
          videoUrl: normalizedVideoUrl,
          updatedAt: new Date().toISOString(),
        };
        await saveToLocalFallback(localNext);
        currentContent = localNext;
        showUserMode();
        showToast("로컬 미리보기에 저장되었습니다. (온라인 게시 시 모든 기기에 반영됩니다)");
      } else {
        // Vercel 배포 환경: Vercel Blob에 저장하여 모든 기기에서 즉시 조회 가능
        const saved = await saveCloudContent({
          adminId: adminSession.id,
          adminPw: adminSession.pw,
          title,
          videoUrl: normalizedVideoUrl,
          imageAction: draftImageAction,
          imageDataUrl: draftImageAction === "upload" ? draftImageSrc : "",
          imageName: draftImageName,
        });

        currentContent = {
          title: saved.title || CONFIG.defaults.title,
          imageUrl: saved.imageUrl || "",
          imageName: saved.imageName || "",
          videoUrl: saved.videoUrl || "",
        };

        showUserMode();
        showToast("저장되었습니다. 이제 모든 기기에서 바로 보입니다.");
      }
    } catch (err) {
      adminError.textContent = err.message || "저장에 실패했습니다.";
      adminError.hidden = false;
    } finally {
      saveAdminBtn.disabled = false;
      saveAdminBtn.textContent = "저장하고 게시하기";
    }
  });

  /* =========================================================
     Initialization (항상 사용자 모드로 기본 시작)
     ========================================================= */
  async function init() {
    try {
      const rawSession = window.sessionStorage.getItem(SESSION_KEY);
      if (rawSession) {
        const parsed = JSON.parse(rawSession);
        if (parsed && parsed.id && parsed.pw) {
          adminSession = parsed;
        }
      }
    } catch (_) {
      adminSession = null;
    }

    // 우선 기본 화면을 즉시 렌더링해 빈 화면 지연 방지
    showUserMode();

    try {
      if (IS_LOCAL_FILE) {
        const saved = await loadFromLocalFallback();
        if (saved) {
          currentContent = {
            title: saved.title || CONFIG.defaults.title,
            imageUrl: saved.imageUrl || saved.imageDataUrl || "",
            imageName: saved.imageName || "",
            videoUrl: saved.videoUrl || "",
          };
          renderUserView();
        }
      } else {
        const saved = await fetchCloudContent();
        if (saved) {
          currentContent = {
            title: saved.title || CONFIG.defaults.title,
            imageUrl: saved.imageUrl || "",
            imageName: saved.imageName || "",
            videoUrl: saved.videoUrl || "",
          };
          renderUserView();
        }
      }
    } catch (err) {
      console.error("[예원문자시스템] 콘텐츠 불러오기 오류:", err);
    }
  }

  init();
})();
