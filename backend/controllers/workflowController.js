// controllers/workflowController.js
const db = require('../db');

exports.createWorkflow = async (req, res) => {
    const { name, trigger_event, trigger_condition, actions } = req.body;
    const createdBy = req.user.userId;

    if (!name || !trigger_event || !actions) {
        return res.status(400).json({ message: 'Name, trigger event, and actions are required.' });
    }

    try {
        const [result] = await db.query(
            `INSERT INTO workflows (name, trigger_event, trigger_condition, created_by) VALUES (?, ?, ?, ?)`,
            [name, trigger_event, JSON.stringify(trigger_condition), createdBy]
        );

        const workflowId = result.insertId;
        for (const action of actions) {
            await db.query(
                `INSERT INTO workflows_actions (workflow_id, action_type, action_config, action_order) VALUES (?, ?, ?, ?)`,
                [workflowId, action.type, JSON.stringify(action.config), action.order]
            );
        }

        res.status(201).json({ message: 'Workflow created successfully.', workflowId });
    } catch (err) {
        console.error('Error creating workflow:', err);
        res.status(500).json({ message: 'Server error.' });
    }
};

exports.getWorkflows = async (req, res) => {
    try {
        const [workflows] = await db.query(`SELECT * FROM workflows`);
        for (const workflow of workflows) {
            const [actions] = await db.query(`SELECT * FROM workflows_actions WHERE workflow_id = ? ORDER BY action_order`, [workflow.id]);
            workflow.actions = actions;
        }
        res.json(workflows);
    } catch (err) {
        console.error('Error fetching workflows:', err);
        res.status(500).json({ message: 'Server error.' });
    }
};
// Add update, delete, and execution logic here