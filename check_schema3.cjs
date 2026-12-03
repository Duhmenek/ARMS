const fs=require("fs"); const dbjs=fs.readFileSync("./server/db.js","utf8"); console.log(dbjs.substring(2000,4000));
