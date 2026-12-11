import { put, get, del } from "@vercel/blob";

/**
 * 예원문자시스템 - Vercel Blob 공용 저장 API
 *
 * [중요] 관리자 아이디 및 비밀번호 변경은
 * 안티그래비티(Antigravity)에서 config.js와 이 파일(api/content.js)을 함께 수정하거나
 * Vercel 환경변수(ADMIN_ID, ADMIN_PW)로 관리합니다.
 */
const ADMIN_ID = process.env.ADMIN_ID || "viva21";
const ADMIN_PW = process.env.ADMIN_PW || "yewon4441#";

const CONTENT_PATH = "yewon/content.json";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
};

function isBlobConfigured() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

function jsonResponse(payload, status = 200) {
  return Response.json(payload, {
    status,
    headers: NO_STORE_HEADERS,
  });
}

function parseDataUrl(dataUrl) {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(
    dataUrl || ""
  );
  if (!match) return null;

  const mimeType = match[1] === "image/jpg" ? "image/jpeg" : match[1];
  const extMap = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
  };
  const buffer = Buffer.from(match[2], "base64");
  return {
    mimeType,
    ext: extMap[mimeType] || "jpg",
    buffer,
  };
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

async function readStoredContent() {
  let result;
  try {
    result = await get(CONTENT_PATH, {
      access: "public",
      useCache: false,
    });
  } catch (err) {
    if (err?.name === "BlobNotFoundError" || err?.statusCode === 404) {
      return null;
    }
    throw err;
  }

  if (!result || result.statusCode !== 200 || !result.stream) {
    return null;
  }

  const text = await new Response(result.stream).text();
  if (!text) return null;
  return JSON.parse(text);
}

/**
 * GET /api/content
 * 로그인 없이 모든 기기(사용자 모드)에서 최신 게시 내용을 조회합니다.
 */
export async function GET() {
  if (!isBlobConfigured()) {
    return jsonResponse({
      configured: false,
      content: null,
    });
  }

  try {
    const content = await readStoredContent();
    return jsonResponse({
      configured: true,
      content,
    });
  } catch (err) {
    console.error("[GET /api/content] Failed to load content from Vercel Blob:", err);
    return jsonResponse(
      {
        configured: true,
        error: "저장된 콘텐츠를 불러오는 중 오류가 발생했습니다.",
      },
      500
    );
  }
}

/**
 * POST /api/content
 * 관리자 인증 후 제목·이미지·동영상 링크를 Vercel Blob에 저장하여 모든 기기에 즉시 게시합니다.
 */
export async function POST(request) {
  if (!isBlobConfigured()) {
    return jsonResponse(
      {
        error:
          "Vercel 프로젝트에 Blob 저장소가 연결되어 있지 않습니다. Vercel 대시보드 → Storage → Blob (Public)을 생성·연결한 뒤 재배포해 주세요.",
      },
      503
    );
  }

  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ error: "잘못된 요청 형식입니다." }, 400);
  }

  const {
    adminId = "",
    adminPw = "",
    title = "",
    videoUrl = "",
    imageAction = "keep", // "keep" | "upload" | "remove"
    imageDataUrl = "",
    imageName = "",
  } = body || {};

  // 관리자 인증 확인
  if (String(adminId).trim() !== ADMIN_ID || String(adminPw) !== ADMIN_PW) {
    return jsonResponse({ error: "관리자 인증에 실패했습니다." }, 401);
  }

  const cleanTitle = String(title).trim().slice(0, 60);
  if (!cleanTitle) {
    return jsonResponse({ error: "제목을 입력해 주세요." }, 400);
  }

  let cleanVideoUrl = "";
  if (String(videoUrl).trim()) {
    cleanVideoUrl = normalizeVideoUrl(String(videoUrl));
    if (!cleanVideoUrl) {
      return jsonResponse({ error: "올바른 동영상 링크(URL)를 입력해 주세요." }, 400);
    }
  }

  try {
    // 기존 저장 내용 조회 (이전 이미지 유지 또는 정리용)
    let existing = null;
    try {
      existing = await readStoredContent();
    } catch (_) {
      existing = null;
    }

    let nextImageUrl = existing?.imageUrl || "";
    let nextImageName = existing?.imageName || "";
    const oldImageUrl = existing?.imageUrl || "";

    if (imageAction === "upload") {
      const parsed = parseDataUrl(imageDataUrl);
      if (!parsed) {
        return jsonResponse(
          { error: "지원하지 않는 이미지 형식입니다. (JPG, PNG, WEBP 권장)" },
          400
        );
      }

      // Vercel Functions 본문 제한(4.5MB) 대비 안전 체크
      if (parsed.buffer.byteLength > 3.5 * 1024 * 1024) {
        return jsonResponse(
          { error: "이미지 용량이 너무 큽니다. 더 작은 이미지를 선택해 주세요." },
          413
        );
      }

      const uploaded = await put(`yewon/banner.${parsed.ext}`, parsed.buffer, {
        access: "public",
        addRandomSuffix: true,
        contentType: parsed.mimeType,
      });

      nextImageUrl = uploaded.url;
      nextImageName = String(imageName || `banner.${parsed.ext}`).slice(0, 120);

      // 이전 이미지 정리 (실패해도 저장은 성공 처리)
      if (oldImageUrl && oldImageUrl !== nextImageUrl && oldImageUrl.includes("blob.vercel-storage.com")) {
        del(oldImageUrl).catch((delErr) =>
          console.error("[POST /api/content] Failed to delete old image blob:", delErr)
        );
      }
    } else if (imageAction === "remove") {
      nextImageUrl = "";
      nextImageName = "";

      if (oldImageUrl && oldImageUrl.includes("blob.vercel-storage.com")) {
        del(oldImageUrl).catch((delErr) =>
          console.error("[POST /api/content] Failed to delete removed image blob:", delErr)
        );
      }
    }

    const nextContent = {
      title: cleanTitle,
      imageUrl: nextImageUrl,
      imageName: nextImageName,
      videoUrl: cleanVideoUrl,
      updatedAt: new Date().toISOString(),
    };

    await put(CONTENT_PATH, JSON.stringify(nextContent), {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json; charset=utf-8",
      cacheControlMaxAge: 0,
    });

    return jsonResponse({
      ok: true,
      content: nextContent,
    });
  } catch (err) {
    console.error("[POST /api/content] Failed to save content to Vercel Blob:", err);
    const msg = String(err?.message || "");
    if (msg.toLowerCase().includes("private")) {
      return jsonResponse(
        {
          error:
            "Vercel Blob 저장소가 Private(비공개)으로 되어 있습니다. Vercel 대시보드 Storage에서 Public(공개) Blob 저장소를 연결해 주세요.",
        },
        500
      );
    }
    return jsonResponse(
      {
        error: "클라우드 저장소(Vercel Blob)에 저장하는 중 오류가 발생했습니다.",
      },
      500
    );
  }
}
