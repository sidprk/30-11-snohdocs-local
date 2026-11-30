import React, { useState, useEffect } from 'react';
import axios from 'axios';

import { FiX, FiPlus, FiTrash2 } from 'react-icons/fi';
// const API_URL = process.env.REACT_APP_API_URL


const WorkflowManagement = ({ API_URL, toast }) => {
    const [workflows, setWorkflows] = useState([]);
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const [newWorkflow, setNewWorkflow] = useState({ name: '', trigger: '', actions: [] });
    const [availableUsers, setAvailableUsers] = useState([]);
    const [availableFolders, setAvailableFolders] = useState([]);

    // Define possible triggers and actions
    const triggerOptions = [
        { value: 'file_upload', label: 'File Upload' },
        { value: 'file_moved', label: 'File Moved' },
        { value: 'file_deleted', label: 'File Deleted' },
    ];

    const actionOptions = [
        { value: 'move_file', label: 'Move File to Folder' },
        { value: 'notify_user', label: 'Notify User' },
        { value: 'archive_file', label: 'Archive File' },
    ];

    const fetchWorkflows = async () => {
        setIsLoading(true);
        try {
            const token = localStorage.getItem('token');
            const res = await axios.get(`${API_URL}/api/workflows`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            setWorkflows(res.data);
        } catch (error) {
            console.error("Error fetching workflows:", error);
        } finally {
            setIsLoading(false);
        }
    };

    const fetchDynamicData = async () => {
        const token = localStorage.getItem('token');
        try {
            const usersRes = await axios.get(`${API_URL}/api/users`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            setAvailableUsers(usersRes.data);

            const foldersRes = await axios.get(`${API_URL}/api/documents/folders`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            setAvailableFolders(foldersRes.data);
        } catch (error) {
            console.error("Error fetching dynamic data:", error);
        }
    };

    useEffect(() => {
        fetchWorkflows();
        fetchDynamicData();
    }, []);

    const handleCreateWorkflow = async () => {
        try {
            const token = localStorage.getItem('token');

            // Transform actions to backend format
            const formattedActions = newWorkflow.actions.map((action, index) => ({
                type: action.action_type,
                config: action.parameters,
                order: index + 1
            }));

            const payload = {
                name: newWorkflow.name,
                trigger_event: newWorkflow.trigger,   // rename key
                trigger_condition: null,              // optional
                actions: formattedActions
            };

            await axios.post(`${API_URL}/api/workflows`, payload, {
                headers: { Authorization: `Bearer ${token}` },
            });

            fetchWorkflows();
            setShowCreateModal(false);
            setNewWorkflow({ name: '', trigger: '', actions: [] });
        } catch (error) {
            console.error("Error creating workflow:", error);
            toast.error('Failed to create workflow. Please try again.');
        }
    };

    const handleAddAction = () => {
        setNewWorkflow({
            ...newWorkflow,
            actions: [...newWorkflow.actions, { action_type: '', parameters: {} }],
        });
    };

    const handleRemoveAction = (index) => {
        const updatedActions = newWorkflow.actions.filter((_, i) => i !== index);
        setNewWorkflow({ ...newWorkflow, actions: updatedActions });
    };

    const handleActionChange = (index, key, value) => {
        const updatedActions = [...newWorkflow.actions];
        if (key === 'action_type') {
            // Reset parameters when action type changes
            updatedActions[index] = { action_type: value, parameters: {} };
        } else {
            updatedActions[index].parameters = { ...updatedActions[index].parameters, [key]: value };
        }
        setNewWorkflow({ ...newWorkflow, actions: updatedActions });
    };

    const renderActionForm = (action, index) => {
        switch (action.action_type) {
            case 'move_file':
                return (
                    <select
                        style={styles.modalInput}
                        value={action.parameters.destination_folder_id || ''}
                        onChange={(e) => handleActionChange(index, 'destination_folder_id', e.target.value)}
                    >
                        <option value="">Select Destination Folder</option>
                        {availableFolders.map((folder) => (
                            <option key={folder.id} value={folder.id}>
                                {folder.name}
                            </option>
                        ))}
                    </select>
                );
            case 'notify_user':
                return (
                    <>
                        <select
                            style={styles.modalInput}
                            value={action.parameters.user_id || ''}
                            onChange={(e) => handleActionChange(index, 'user_id', e.target.value)}
                        >
                            <option value="">Select User to Notify</option>
                            {availableUsers.map((user) => (
                                <option key={user.id} value={user.id}>
                                    {user.username}
                                </option>
                            ))}
                        </select>
                        <input
                            style={styles.modalInput}
                            type="text"
                            placeholder="Notification Message"
                            value={action.parameters.message || ''}
                            onChange={(e) => handleActionChange(index, 'message', e.target.value)}
                        />
                    </>
                );
            case 'archive_file':
                return (
                    <p style={{ color: '#5f6368', fontSize: '14px' }}>This action will automatically archive the file.</p>
                );
            default:
                return null;
        }
    };

    const styles = {
        page: {
            display: 'flex',
            height: '100vh',
            backgroundColor: '#F8FAFC',
            fontFamily: 'Segoe UI, Roboto, sans-serif',
        },
        contentWrapper: {
            flexGrow: 1,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
        },
        mainContent: {
            flexGrow: 1,
            padding: '24px 40px',
            overflowY: 'auto',
        },
        pageTitle: {
            fontSize: '24px',
            fontWeight: '600',
            color: '#202124',
            margin: '0 0 20px 0',
        },
        button: {
            backgroundColor: '#1967d2',
            color: 'white',
            border: 'none',
            borderRadius: '8px',
            padding: '10px 20px',
            fontSize: '14px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontWeight: '600',
            transition: 'background-color 0.3s',
        },
        card: {
            backgroundColor: '#fff',
            border: '1px solid #e0e0e0',
            borderRadius: '12px',
            padding: '20px',
            marginBottom: '16px',
            boxShadow: '0 2px 4px rgba(0,0,0,0.05)',
        },
        cardTitle: {
            fontSize: '18px',
            fontWeight: '600',
            margin: '0 0 8px 0',
            color: '#202124',
        },
        modalOverlay: {
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 1000,
        },
        modal: {
            backgroundColor: 'white',
            padding: '30px',
            borderRadius: '12px',
            width: '500px',
            maxHeight: '80vh',
            overflowY: 'auto',
            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
            position: 'relative',
        },
        closeButton: {
            position: 'absolute',
            top: '15px',
            right: '15px',
            backgroundColor: 'transparent',
            border: 'none',
            cursor: 'pointer',
            fontSize: '20px',
            color: '#5f6368',
        },
        modalTitle: {
            fontSize: '22px',
            fontWeight: '600',
            marginBottom: '20px',
            color: '#202124',
        },
        modalInput: {
            width: '100%',
            padding: '10px',
            marginBottom: '15px',
            border: '1px solid #ccc',
            borderRadius: '8px',
            boxSizing: 'border-box',
        },
        formGroup: {
            marginBottom: '20px',
        },
        formLabel: {
            fontWeight: '600',
            marginBottom: '8px',
            display: 'block',
            color: '#3c4043',
        },
        actionContainer: {
            border: '1px dashed #ccc',
            padding: '15px',
            borderRadius: '8px',
            marginBottom: '15px',
            position: 'relative',
        },
        removeActionBtn: {
            position: 'absolute',
            top: '10px',
            right: '10px',
            background: 'none',
            border: 'none',
            color: 'red',
            cursor: 'pointer',
        },
    };

    return (
        <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <h1 style={styles.pageTitle}>Workflow Management</h1>
                <button style={styles.button} onClick={() => setShowCreateModal(true)}>
                    <FiPlus /> Create New Workflow
                </button>
            </div>

            {isLoading ? (
                <p>Loading workflows...</p>
            ) : workflows.length === 0 ? (
                <p>No workflows have been created yet.</p>
            ) : (
                workflows.map((wf) => (
                    <div key={wf.id} style={styles.card}>
                        <h3 style={styles.cardTitle}>{wf.name}</h3>
                        <p><strong>Trigger:</strong> {wf.trigger_event}</p>
                        <div style={{ marginTop: '10px' }}>
                            <strong>Actions:</strong>
                            {wf.actions.length === 0 ? (
                                <p>No actions defined.</p>
                            ) : (
                                wf.actions.map((action, index) => (
                                    <p key={index} style={{ margin: '5px 0', fontSize: '14px' }}>
                                        - {action.action_type}
                                        {Object.entries(action.action_config ? JSON.parse(action.action_config) : {}).map(([key, value]) => (
                                            <span key={key}> ({key}: {value})</span>
                                        ))}
                                    </p>
                                ))
                            )}
                        </div>
                    </div>
                ))
            )}

            {/* Create Workflow Modal */}
            {showCreateModal && (
                <div style={styles.modalOverlay} onClick={() => setShowCreateModal(false)}>
                    <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
                        <button style={styles.closeButton} onClick={() => setShowCreateModal(false)}>
                            <FiX />
                        </button>
                        <h2 style={styles.modalTitle}>Create New Workflow</h2>
                        <div style={styles.formGroup}>
                            <label style={styles.formLabel}>Workflow Name</label>
                            <input
                                style={styles.modalInput}
                                type="text"
                                value={newWorkflow.name}
                                onChange={(e) => setNewWorkflow({ ...newWorkflow, name: e.target.value })}
                                placeholder="e.g., File Cleanup Automation"
                            />
                        </div>
                        <div style={styles.formGroup}>
                            <label style={styles.formLabel}>Trigger Event</label>
                            <select
                                style={styles.modalInput}
                                value={newWorkflow.trigger}
                                onChange={(e) => setNewWorkflow({ ...newWorkflow, trigger: e.target.value })}
                            >
                                <option value="">Select a trigger</option>
                                {triggerOptions.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div style={styles.formGroup}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <label style={styles.formLabel}>Actions</label>
                                <button style={{ ...styles.button, padding: '6px 12px' }} onClick={handleAddAction}>
                                    <FiPlus /> Add Action
                                </button>
                            </div>
                            {newWorkflow.actions.map((action, index) => (
                                <div key={index} style={styles.actionContainer}>
                                    <button style={styles.removeActionBtn} onClick={() => handleRemoveAction(index)}>
                                        <FiTrash2 />
                                    </button>
                                    <label style={styles.formLabel}>Action {index + 1} Type</label>
                                    <select
                                        style={styles.modalInput}
                                        value={action.action_type}
                                        onChange={(e) => handleActionChange(index, 'action_type', e.target.value)}
                                    >
                                        <option value="">Select an action</option>
                                        {actionOptions.map((opt) => (
                                            <option key={opt.value} value={opt.value}>
                                                {opt.label}
                                            </option>
                                        ))}
                                    </select>
                                    {renderActionForm(action, index)}
                                </div>
                            ))}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                            <button
                                style={{ ...styles.button, backgroundColor: '#ccc', color: '#333' }}
                                onClick={() => setShowCreateModal(false)}
                            >
                                Cancel
                            </button>
                            <button style={styles.button} onClick={handleCreateWorkflow}>
                                Create
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>


    );
};

export default WorkflowManagement;