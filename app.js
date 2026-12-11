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

  const SESSION_KEY = "yewon_sms_logged_in";
  const STORAGE_KEY = "yewon_sms_content_v1";
  const DB_NAME = "YewonMessageSystemDB";
  const DB_VERSION = 1;
  const STORE_NAME = "content";
  const RECORD_KEY = "main";

  // DOM Elements
  const loginView = document.getElementById("loginView");
  const mainView = document.getElementById("mainView");
  const loginForm = document.getElementById("loginForm");
  const loginIdInput = document.getElementById("loginId");
  const loginPwInput = document.getElementById("loginPw");
  const togglePwBtn = document.getElementById("togglePwBtn");
  const eyeIcon = document.getElementById("eyeIcon");
  const loginError = document.getElementById("loginError");

  const displayTitle = document.getElementById("displayTitle");
  const displayImage = document.getElementById("displayImage");
  const portraitFrame = document.querySelector(".portrait-frame");
  const imagePlaceholder = document.getElementById("imagePlaceholder");
  const videoLinkBtn = document.getElementById("videoLinkBtn");
  const videoBtnText = document.getElementById("videoBtnText");

  const openAdminBtn = document.getElementById("openAdminBtn");
  const logoutBtn = document.getElementById("logoutBtn");

  const adminModal = document.getElementById("adminModal");
  const closeAdminBtn = document.getElementById("closeAdminBtn");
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

  const toastEl = document.getElementById("toast");

  // App State
  let currentContent = {
    title: CONFIG.defaults.title,
    imageDataUrl: CONFIG.defaults.imageDataUrl,
    imageName: "",
    videoUrl: CONFIG.defaults.videoUrl,
  };

  // Draft state inside Admin Modal
  let draftImageDataUrl = "";
  let draftImageName = "";
  let toastTimer = null;

  /* =========================================================
     Storage Layer (IndexedDB with localStorage Fallback)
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

  async function saveContentToStorage(data) {
    let saved = false;

    // 1. Primary: IndexedDB (handles large high-res images cleanly)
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
    } catch (_) {
      // Fallback handled below
    }

    // 2. Mirror / Fallback: localStorage
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      saved = true;
    } catch (_) {
      // If image exceeds localStorage quota, IndexedDB already holds it
    }

    if (!saved) {
      throw new Error("브라우저 저장소에 데이터를 저장하지 못했습니다.");
    }
  }

  async function loadContentFromStorage() {
    // 1. Try IndexedDB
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
    } catch (_) {
      // Fall back to localStorage
    }

    // 2. Fallback: localStorage
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return JSON.parse(raw);
      }
    } catch (_) {
      // Ignore storage errors
    }

    return null;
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
    }, 2600);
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
          const MAX_WIDTH = 1440;
          const MAX_HEIGHT = 2560;
          let targetW = img.naturalWidth;
          let targetH = img.naturalHeight;

          // Only downscale excessively huge photos while keeping crisp smartphone resolution
          if (targetW > MAX_WIDTH || targetH > MAX_HEIGHT) {
            const ratio = Math.min(MAX_WIDTH / targetW, MAX_HEIGHT / targetH);
            targetW = Math.round(targetW * ratio);
            targetH = Math.round(targetH * ratio);
          }

          // If image is already compact (< 600KB) and within bounds, keep original encoding
          if (
            targetW === img.naturalWidth &&
            targetH === img.naturalHeight &&
            file.size <= 600 * 1024
          ) {
            resolve(originalDataUrl);
            return;
          }

          try {
            const canvas = document.createElement("canvas");
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext("2d");
            ctx.drawImage(img, 0, 0, targetW, targetH);

            const outputType = file.type === "image/png" ? "image/png" : "image/jpeg";
            const compressed =
              outputType === "image/png"
                ? canvas.toDataURL("image/png")
                : canvas.toDataURL("image/jpeg", 0.88);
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
     Rendering
     ========================================================= */
  function renderMainView() {
    // 1. 제목
    const titleText = (currentContent.title || "").trim() || CONFIG.defaults.title;
    displayTitle.textContent = titleText;

    // 2. 스마트폰 세로 비율 이미지
    if (currentContent.imageDataUrl) {
      displayImage.src = currentContent.imageDataUrl;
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
      : "동영상 링크 미등록";
  }

  function renderAdminPreview() {
    if (draftImageDataUrl) {
      adminImagePreview.src = draftImageDataUrl;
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

  function setLoggedIn(isLoggedIn) {
    if (isLoggedIn) {
      try {
        window.sessionStorage.setItem(SESSION_KEY, "1");
      } catch (_) {}
      loginView.hidden = true;
      mainView.hidden = false;
      renderMainView();
    } else {
      try {
        window.sessionStorage.removeItem(SESSION_KEY);
      } catch (_) {}
      closeAdminModal();
      mainView.hidden = true;
      loginView.hidden = false;
      loginForm.reset();
      loginError.hidden = true;
      loginPwInput.type = "password";
      eyeIcon.innerHTML =
        '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>';
      loginIdInput.focus();
    }
  }

  /* =========================================================
     Admin Modal Controls
     ========================================================= */
  function openAdminModal() {
    adminTitleInput.value = currentContent.title || "";
    adminVideoInput.value = currentContent.videoUrl || "";
    draftImageDataUrl = currentContent.imageDataUrl || "";
    draftImageName = currentContent.imageName || (draftImageDataUrl ? "저장된 이미지" : "");
    adminImageInput.value = "";
    adminError.hidden = true;

    renderAdminPreview();
    adminModal.hidden = false;
    adminTitleInput.focus();
  }

  function closeAdminModal() {
    adminModal.hidden = true;
    adminError.hidden = true;
  }

  async function handleSelectedFile(file) {
    if (!file) return;
    adminError.hidden = true;
    try {
      const dataUrl = await processImageFile(file);
      draftImageDataUrl = dataUrl;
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
  // 비밀번호 보기/숨기기
  togglePwBtn.addEventListener("click", () => {
    const isHidden = loginPwInput.type === "password";
    loginPwInput.type = isHidden ? "text" : "password";
    eyeIcon.innerHTML = isHidden
      ? '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path><line x1="1" y1="1" x2="23" y2="23"></line>'
      : '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>';
  });

  // 로그인 제출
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
      loginError.hidden = true;
      setLoggedIn(true);
      showToast("관리자로 로그인되었습니다.");
    } else {
      loginError.textContent = "아이디 또는 비밀번호가 일치하지 않습니다.";
      loginError.hidden = false;
      loginPwInput.select();
    }
  });

  // 로그아웃
  logoutBtn.addEventListener("click", () => {
    setLoggedIn(false);
    showToast("로그아웃되었습니다.");
  });

  // 동영상 링크 버튼 클릭
  videoLinkBtn.addEventListener("click", () => {
    if (!currentContent.videoUrl) {
      showToast("등록된 동영상 링크가 없습니다. 관리자 메뉴에서 입력해 주세요.");
      return;
    }
    window.open(currentContent.videoUrl, "_blank", "noopener,noreferrer");
  });

  // 관리자 메뉴 열기/닫기
  openAdminBtn.addEventListener("click", openAdminModal);
  closeAdminBtn.addEventListener("click", closeAdminModal);
  cancelAdminBtn.addEventListener("click", closeAdminModal);

  adminModal.addEventListener("click", (e) => {
    if (e.target === adminModal) {
      closeAdminModal();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !adminModal.hidden) {
      closeAdminModal();
    }
  });

  // 이미지 파일 선택
  adminImageInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    handleSelectedFile(file);
  });

  // 드래그 앤 드롭 업로드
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

  // 이미지 삭제
  removeImageBtn.addEventListener("click", () => {
    draftImageDataUrl = "";
    draftImageName = "";
    adminImageInput.value = "";
    renderAdminPreview();
  });

  // 동영상 링크 미리 열어보기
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

  // 관리자 메뉴 저장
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

    const nextContent = {
      title,
      imageDataUrl: draftImageDataUrl,
      imageName: draftImageName,
      videoUrl: normalizedVideoUrl,
      updatedAt: new Date().toISOString(),
    };

    saveAdminBtn.disabled = true;
    saveAdminBtn.textContent = "저장 중...";

    try {
      await saveContentToStorage(nextContent);
      currentContent = nextContent;
      renderMainView();
      closeAdminModal();
      showToast("설정이 저장되었습니다.");
    } catch (err) {
      adminError.textContent = err.message || "저장에 실패했습니다.";
      adminError.hidden = false;
    } finally {
      saveAdminBtn.disabled = false;
      saveAdminBtn.textContent = "저장하기";
    }
  });

  /* =========================================================
     Initialization
     ========================================================= */
  async function init() {
    const saved = await loadContentFromStorage();
    if (saved) {
      currentContent = {
        title: saved.title || CONFIG.defaults.title,
        imageDataUrl: saved.imageDataUrl || "",
        imageName: saved.imageName || "",
        videoUrl: saved.videoUrl || "",
      };
    }

    let hasSession = false;
    try {
      hasSession = window.sessionStorage.getItem(SESSION_KEY) === "1";
    } catch (_) {}

    setLoggedIn(hasSession);
  }

  init();
})();
