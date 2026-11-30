// src/components/Settings.jsx
import React, { useState } from 'react';
import Groups from './Groups';
import Profile from './Profile';
import Copyright from "../components/common/Copyright"; // Add this import
import SystemAudit from './SystemAudit';
import { useLocation, useNavigate } from "react-router-dom";

const Settings = ({axiosInstance,API_URL,toast}) => {
  const [activeTab, setActiveTab] = useState('settings');
  const location = useLocation();


  const styles = {
    page: {
      display: '',
      height: '100vh',
      backgroundColor: '#F8FAFC',
      // fontFamily: 'Segoe UI, Roboto, sans-serif',
    },
    contentWrapper: {
      flexGrow: 1,
      display: 'flex',
      overflow: 'hidden',
    },
    mainArea: {
      display: 'flex',
      flexGrow: 1,
      padding: "15px 0px 25px 35px"
    },
    innerSidebar: {
      width: '220px',
      backgroundColor: '#fff',
      borderRight: '1px solid #ddd',
      padding: '20px',
      boxSizing: 'border-box',
      borderRadius: "5px 0 0 5px"
    },
    innerItem: {
      padding: '12px 15px',
      marginBottom: '10px',
      borderRadius: '8px',
      cursor: 'pointer',
      fontWeight: '500',
      color: '#333',
      transition: 'all 0.2s',
    },
    innerItemHover: {
      backgroundColor: '#f0f4ff',
      color: '#1967d2',
    },
    mainContent: {
      flexGrow: 1,
      padding: '24px 40px',
      overflowY: 'auto',
      backgroundColor: '#f9f9f9',
    },
    pageTitle: {
      fontSize: '24px',
      fontWeight: '600',
      color: '#202124',
      margin: 0,
      marginBottom: '20px',
    },
  };

  // Determine which component to render based on current route
  const renderContent = () => {
    switch(location.pathname) {
      case '/settings/groups':
        return <Groups axiosInstance={axiosInstance}  toast={toast}/>;
      case '/settings/profile':
        return <Profile axiosInstance={axiosInstance} toast={toast}/>;
      case '/settings/copyright': // Add this case
        return <Copyright axiosInstance={axiosInstance} toast={toast}/>;
      case '/settings/system-audit':
        return <SystemAudit axiosInstance={axiosInstance} toast={toast}/>;
      default:
        return (
          <>
            <h1 style={styles.pageTitle}>Settings</h1>
            <p>Manage your account preferences and settings here.</p>
            <p>Select an option from the sidebar to get started.</p>
          </>
        );
    }
  };

  return (
 <>
    {renderContent()}
 </>
          
  );
};

export default Settings;