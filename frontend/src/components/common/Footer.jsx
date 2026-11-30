// Footer.jsx
import React from "react";

const Footer = () => {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="w-full bg-white border-t border-slate-200/90 py-1.5 sm:py-1 px-3 sm:px-6 flex items-center justify-center text-center z-10 shrink-0 select-none min-h-[26px]">
      <p className="text-slate-500 text-[10px] sm:text-[11px] font-medium tracking-wide m-0 leading-tight text-center max-w-full break-words">
        Copyright © {currentYear} SNOHBRICKS TECHNOLOGY PVT.LTD. All Rights Reserved.
      </p>
    </footer>
  );
};

export default Footer;