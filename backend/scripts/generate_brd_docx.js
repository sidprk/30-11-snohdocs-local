const HTMLtoDOCX = require('html-to-docx');
const fs = require('fs');
const path = require('path');

const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>BRD - Approval Workflows Integration</title>
    <style>
        body { font-family: 'Arial', sans-serif; line-height: 1.6; color: #333; }
        h1 { color: #1e3d59; border-bottom: 2px solid #1e3d59; padding-bottom: 5px; }
        h2 { color: #17b978; margin-top: 20px; }
        h3 { color: #086972; }
        table { width: 100%; border-collapse: collapse; margin-top: 15px; margin-bottom: 15px; }
        th, td { border: 1px solid #ddd; padding: 10px; text-align: left; }
        th { background-color: #f7f9fa; color: #1e3d59; font-weight: bold; }
        code { background-color: #f4f4f4; padding: 2px 5px; font-family: monospace; }
        pre { background-color: #f4f4f4; padding: 10px; border-left: 4px solid #1e3d59; overflow-x: auto; font-family: monospace; }
        ul { margin-bottom: 15px; }
    </style>
</head>
<body>
    <h1>Business Requirements Document (BRD): Approval Workflows Integration</h1>
    
    <h2>Document Control</h2>
    <ul>
        <li><strong>Document Title:</strong> Business Requirements Document (BRD) - Approval Workflows Integration</li>
        <li><strong>Version:</strong> 1.0.0</li>
        <li><strong>Status:</strong> Proposed</li>
        <li><strong>Author:</strong> Antigravity AI Co-Pilot</li>
        <li><strong>Date:</strong> July 16, 2026</li>
    </ul>

    <hr>

    <h2>1. Executive Summary & Business Case</h2>
    <p>Currently, the <strong>Snoh DMS</strong> processes uploaded documents, extracts their summary, detects their category (<code>file_type</code>), indexes their metadata properties as JSON, and makes them available for search/RAG. However, there is no automated governance or approval mechanism in place.</p>
    <p>Implementing <strong>Approval Workflows</strong> allows organizations to enforce compliance, automate standard operating procedures (SOPs), and manage task lifecycles directly within Snoh DMS. By binding approval gates to the dynamic metadata extracted from files (e.g., invoice amounts, signatory names, document types), the system transitions from a passive file repository to an active business operations manager.</p>

    <h3>Key Objectives:</h3>
    <ol>
        <li><strong>Automate Governance:</strong> Route documents automatically to appropriate reviewers based on extracted metadata criteria.</li>
        <li><strong>Real-time Status Management:</strong> Prevent files from being widely shared or downloaded before they are reviewed and approved.</li>
        <li><strong>Audit Readiness:</strong> Record historical logs of who approved/rejected/modified a document, when, and why.</li>
    </ol>

    <hr>

    <h2>2. Functional Architecture & User Journeys</h2>
    <p>The approval system functions on three key interaction layers:</p>
    <ol>
        <li><strong>Ingestion Layer:</strong> <code>processDocument.js</code> intercepts processed files.</li>
        <li><strong>Evaluation Layer:</strong> Checks trigger rules and routes documents matching conditions.</li>
        <li><strong>Interaction Layer:</strong> Approvers choose to Approve, Reject, or Request Info, shifting the document state.</li>
    </ol>

    <hr>

    <h2>3. Database Schema Design (New & Modified Tables)</h2>
    <p>To support state management, multistage routing, and audits, we define the following schema structure:</p>

    <h3>A. Modified Table: <code>documents</code></h3>
    <p>We add new status values for governance tracking:</p>
    <pre>ALTER TABLE documents MODIFY COLUMN status ENUM('active', 'deleted', 'pending_approval', 'rejected', 'info_requested') DEFAULT 'active';</pre>

    <h3>B. New Table: <code>workflow_approvals</code></h3>
    <p>Tracks the overall lifecycle of an active document approval process.</p>
    <pre>
CREATE TABLE workflow_approvals (
    id INT AUTO_INCREMENT PRIMARY KEY,
    document_id INT NOT NULL,
    workflow_id INT NOT NULL,
    current_stage_order INT DEFAULT 1,
    status ENUM('pending', 'approved', 'rejected', 'recalled') DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
    FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE
);
    </pre>

    <h3>C. New Table: <code>workflow_approval_stages</code></h3>
    <p>Enables multi-stage approvals. For example: Stage 1 (Department Manager Approval) -> Stage 2 (Finance Head Approval).</p>
    <pre>
CREATE TABLE workflow_approval_stages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    workflow_id INT NOT NULL,
    stage_name VARCHAR(255) NOT NULL,
    stage_order INT NOT NULL,
    approver_role VARCHAR(100) DEFAULT NULL,
    approver_user_id INT DEFAULT NULL,
    approval_type ENUM('single', 'all_parallel', 'any_one') DEFAULT 'single',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE
);
    </pre>

    <h3>D. New Table: <code>workflow_approval_tasks</code></h3>
    <p>Tracks individual actions assigned to specific users for the active stage.</p>
    <pre>
CREATE TABLE workflow_approval_tasks (
    id INT AUTO_INCREMENT PRIMARY KEY,
    approval_id INT NOT NULL,
    stage_id INT NOT NULL,
    approver_id INT NOT NULL,
    status ENUM('pending', 'approved', 'rejected', 'info_requested') DEFAULT 'pending',
    comments TEXT,
    action_taken_at TIMESTAMP NULL DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (approval_id) REFERENCES workflow_approvals(id) ON DELETE CASCADE,
    FOREIGN KEY (stage_id) REFERENCES workflow_approval_stages(id) ON DELETE CASCADE
);
    </pre>

    <h3>E. New Table: <code>workflow_approval_logs</code></h3>
    <p>A read-only, tamper-proof history of all movements for compliance audit.</p>
    <pre>
CREATE TABLE workflow_approval_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    document_id INT NOT NULL,
    action_taken_by INT NOT NULL,
    action_type VARCHAR(50) NOT NULL,
    comments TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
    </pre>

    <hr>

    <h2>4. Condition & Trigger Matrix</h2>
    <table>
        <thead>
            <tr>
                <th>Use Case / Capability</th>
                <th>Primary Condition to Activate</th>
                <th>Input Source</th>
                <th>Target Controller / Service</th>
                <th>Action Performed</th>
            </tr>
        </thead>
        <tbody>
            <tr>
                <td><strong>BPM & Workflow Routing</strong></td>
                <td>Database rule trigger matched</td>
                <td>file_type, custom keys like total_amount</td>
                <td>workflowController.js</td>
                <td>Evaluates comparison queries. Changes document state to 'pending' or routes it to specific departments.</td>
            </tr>
            <tr>
                <td><strong>Template Auto-Filling</strong></td>
                <td>Upload of KYC / onboarding documents</td>
                <td>customerPAN, companyName, address, signatoryName</td>
                <td>agreementController.js</td>
                <td>Feeds details directly into Docxtemplater parameters, automatically generating standard agreement packages.</td>
            </tr>
            <tr>
                <td><strong>Expiry Notifications</strong></td>
                <td>Presence of calendar dates in metadata</td>
                <td>expiry_date, due_date, renewal_date</td>
                <td>emailController.js</td>
                <td>Daily scheduler job checks dates and triggers emails to the document owner at specific intervals.</td>
            </tr>
            <tr>
                <td><strong>Dynamic RBAC & Watermarking</strong></td>
                <td>Sensitive content flags or High Confidentiality metadata</td>
                <td>confidentiality_level, PII detection</td>
                <td>watermarkService.js</td>
                <td>Dynamically generates watermarks on PDF page requests. Disables public link sharing.</td>
            </tr>
        </tbody>
    </table>

    <hr>

    <h2>5. Codebase Impact & Implementation Changes</h2>
    <h3>Backend Implementation</h3>
    <h4>1. Ingestion Interceptor</h4>
    <p><strong>File:</strong> processDocument.js</p>
    <p><strong>Changes:</strong> After extracting metadata via Azure OpenAI, run the workflow evaluation engine. If conditions match, set the document status to 'pending_approval' and insert records in workflow_approvals and workflow_approval_tasks.</p>

    <h4>2. Access Protection Guard</h4>
    <p><strong>File:</strong> downloadController.js and shareController.js</p>
    <p><strong>Changes:</strong> Add middle-tier middleware checks. If documents.status === 'pending_approval', block public links download and external file sharing. Only the document owner, active approver, and Super Admin should have access.</p>

    <h4>3. Approval Controller & Routes</h4>
    <p><strong>File:</strong> Create backend/controllers/approvalController.js and add routes to backend/routes/workflowRoutes.js.</p>
    <p><strong>Endpoints to introduce:</strong></p>
    <ul>
        <li><code>GET /api/approvals/pending</code> - Returns all documents pending approval for the currently logged-in user.</li>
        <li><code>POST /api/approvals/:id/action</code> - Handles Approve, Reject, or Request Info decisions.</li>
    </ul>

    <h3>Frontend Implementation</h3>
    <h4>1. Approvals Inbox Dashboard</h4>
    <p><strong>Components:</strong> Create frontend/src/components/Workflow/ApprovalsInbox.jsx</p>
    <p><strong>Details:</strong> Table displaying files awaiting user review. Side-by-side view showing the document preview, extracted metadata keys (from database), and action buttons (Approve, Reject, Request Details).</p>

    <h4>2. Status Badges & Action Blockers</h4>
    <p><strong>Components:</strong> Modify frontend/src/components/FormManager/DynamicTable.jsx</p>
    <p><strong>Details:</strong> Displays status badges next to documents. Gray-out share/download buttons for files under review.</p>
</body>
</html>
`;

async function convert() {
    console.log("Generating DOCX Word file...");
    try {
        const docxBuffer = await HTMLtoDOCX(htmlContent, null, {
            table: { row: { cantSplit: true } },
            footer: true,
            header: true,
            pageNumber: true,
        });
        
        const outputPath = path.join(__dirname, "..", "..", "BRD_Approval_Workflows.docx");
        fs.writeFileSync(outputPath, docxBuffer);
        console.log("SUCCESS: Created BRD_Approval_Workflows.docx in workspace root!");
    } catch(err) {
        console.error("FAILED to generate docx:", err.message);
    }
}

convert();
