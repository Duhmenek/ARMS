const fs = require("fs");
let code = fs.readFileSync("arms-app/server/index.js", "utf8");

// Find exact content around line 485
const lines = code.split('\n');
for (let i = 483; i < 490; i++) {
  console.log(i+1 + ': ' + lines[i]);
}
