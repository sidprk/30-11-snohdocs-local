import React from "react";
import MailConfigForm from "./MailConfigForm";

const MailImport = ({ axiosInstance, toast, API_URL, useUpload }) => {
  return (
    <>
      <MailConfigForm axiosInstance={axiosInstance} toast={toast} API_URL={API_URL} useUpload={useUpload} />
    </>
  );
};

export default MailImport;
