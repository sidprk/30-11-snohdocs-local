const path = require("path");

function buildFolderTree(files) {
    const root = { name: "__root__", folders: [], files: [] };

    files.forEach(file => {
        const parts = (file.relative_path || file.filename).split("/").filter(Boolean);
        let current = root;

        parts.forEach((part, index) => {
            const isLast = index === parts.length - 1;

            // check if it's a file (has extension) or folder
            const hasExtension = path.extname(part) !== "";

            if (isLast && hasExtension) {
                // it's a file
                current.files.push(file);
            } else {
                // it's a folder
                let folder = current.folders.find(f => f.name === part);
                if (!folder) {
                    folder = { name: part, folders: [], files: [] };
                    current.folders.push(folder);
                }
                current = folder;
            }
        });
    });

    return root;
}

module.exports = buildFolderTree;
