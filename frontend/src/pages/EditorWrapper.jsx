import React ,{ useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import Editor from "./Editor";

function EditorWrapper({axiosInstance,API_URL}) {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const versionId = searchParams.get("versionId");
  console.log( "Api_url in editor wrapper",API_URL)

  // 🔥 KEY FORCES FULL REMOUNT
  return <Editor key={`${id}-${versionId || "original"}`} axiosInstance={axiosInstance} API_URL={API_URL} />;
}

export default EditorWrapper;