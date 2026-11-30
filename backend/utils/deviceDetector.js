/**
 * Device Detector Utility
 * Classifies client user-agent into 3 distinct device slots:
 * - 'desktop' (Windows, macOS, Linux, ChromeOS)
 * - 'tablet' (iPad, Android Tablets)
 * - 'mobile' (iPhone, Android Mobile)
 */

function detectDeviceInfo(req) {
  const userAgent = req?.headers?.["user-agent"] || "";
  
  // Extract client IP address
  let ip = req?.headers?.["x-forwarded-for"] || 
           req?.headers?.["x-real-ip"] || 
           req?.socket?.remoteAddress || 
           req?.ip || 
           "";

  if (ip && ip.includes(",")) {
    ip = ip.split(",")[0].trim();
  }
  if (ip === "::1" || ip === "127.0.0.1") {
    ip = "127.0.0.1 (Localhost)";
  } else if (ip.startsWith("::ffff:")) {
    ip = ip.replace("::ffff:", "");
  }

  const ua = userAgent.toLowerCase();

  let deviceType = "desktop";
  let deviceName = "Desktop PC";
  let osName = "Unknown OS";
  let browserName = "Unknown Browser";

  // 1. Detect Tablet vs Mobile vs Desktop
  const isIPad = /ipad|macintosh/i.test(userAgent) && (req?.headers?.["max-touch-points"] > 1 || /ipad/i.test(userAgent));
  const isAndroidTablet = /android/i.test(userAgent) && !/mobile/i.test(userAgent);
  const isTablet = isIPad || isAndroidTablet || /tablet|playbook|silk/i.test(userAgent);

  const isIPhone = /iphone|ipod/i.test(userAgent);
  const isAndroidMobile = /android.*mobile|mobile.*android/i.test(userAgent);
  const isMobile = !isTablet && (isIPhone || isAndroidMobile || /mobile|blackberry|iemobile|opera mini|webos/i.test(userAgent));

  if (isTablet) {
    deviceType = "tablet";
    if (isIPad) {
      deviceName = "Apple iPad";
      osName = "iPadOS";
    } else if (isAndroidTablet) {
      deviceName = "Android Tablet";
      osName = "Android OS";
    } else {
      deviceName = "Tablet Device";
      osName = "Tablet OS";
    }
  } else if (isMobile) {
    deviceType = "mobile";
    if (isIPhone) {
      deviceName = "Apple iPhone";
      osName = "iOS";
    } else if (isAndroidMobile) {
      deviceName = "Android Phone";
      osName = "Android OS";
    } else {
      deviceName = "Mobile Device";
      osName = "Mobile OS";
    }
  } else {
    deviceType = "desktop";
    if (/windows/i.test(userAgent)) {
      deviceName = "Windows PC / Laptop";
      if (/windows nt 10.0/i.test(userAgent)) osName = "Windows 10 / 11";
      else if (/windows nt 6.3/i.test(userAgent)) osName = "Windows 8.1";
      else if (/windows nt 6.1/i.test(userAgent)) osName = "Windows 7";
      else osName = "Windows OS";
    } else if (/macintosh|mac os x/i.test(userAgent)) {
      deviceName = "MacBook / iMac";
      osName = "macOS";
    } else if (/cros/i.test(userAgent)) {
      deviceName = "Chromebook";
      osName = "ChromeOS";
    } else if (/linux/i.test(userAgent)) {
      deviceName = "Linux Desktop";
      osName = "Linux";
    } else {
      deviceName = "Desktop Computer";
      osName = "Desktop OS";
    }
  }

  // OS Version extraction refinements
  if (/os (\d+[_\.]\d+)/i.test(userAgent)) {
    const v = userAgent.match(/os (\d+[_\.]\d+)/i)?.[1]?.replace("_", ".");
    if (v) osName = `${osName} ${v}`;
  } else if (/android (\d+(\.\d+)?)/i.test(userAgent)) {
    const v = userAgent.match(/android (\d+(\.\d+)?)/i)?.[1];
    if (v) osName = `Android ${v}`;
  }

  // 2. Detect Browser
  if (/edg\//i.test(userAgent)) {
    const v = userAgent.match(/edg\/(\d+)/i)?.[1] || "";
    browserName = `Microsoft Edge ${v}`.trim();
  } else if (/opr\/|opera\//i.test(userAgent)) {
    const v = userAgent.match(/(?:opr|opera)\/(\d+)/i)?.[1] || "";
    browserName = `Opera ${v}`.trim();
  } else if (/chrome\/|crios\//i.test(userAgent)) {
    const v = userAgent.match(/(?:chrome|crios)\/(\d+)/i)?.[1] || "";
    browserName = `Google Chrome ${v}`.trim();
  } else if (/firefox\/|fxios\//i.test(userAgent)) {
    const v = userAgent.match(/(?:firefox|fxios)\/(\d+)/i)?.[1] || "";
    browserName = `Mozilla Firefox ${v}`.trim();
  } else if (/safari/i.test(userAgent) && !/chrome|crios|android/i.test(userAgent)) {
    const v = userAgent.match(/version\/(\d+)/i)?.[1] || "";
    browserName = `Apple Safari ${v}`.trim();
  } else {
    browserName = "Web Browser";
  }

  return {
    deviceType,
    deviceName,
    osName,
    browserName,
    ipAddress: ip || "Unknown IP",
    userAgent: userAgent || "Unknown UA",
  };
}

module.exports = { detectDeviceInfo };
