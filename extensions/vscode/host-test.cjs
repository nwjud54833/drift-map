// Run only in an isolated extension test host. No application credentials required.
const v = require("vscode");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
exports.run = async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "driftmap-host-"));
  const log = (message) => {
    console.log(message);
    if (process.env.DRIFTMAP_HOST_LOG)
      fs.appendFileSync(process.env.DRIFTMAP_HOST_LOG, message + "\n");
  };
  try {
    const ext = v.extensions.getExtension("driftmap.driftmap");
    assert(ext);
    await ext.activate();
    const commands = await v.commands.getCommands();
    for (const name of ["compare","open","against","history","copy","save"])
      assert(commands.includes("driftmap." + name));
    log("Extension active, all six commands registered");
    const write = (filename, body) => {
      const file = path.join(dir, filename);
      fs.writeFileSync(file, JSON.stringify(body,null,2));
      return v.Uri.file(file);
    };
    const a = write("old.json", {id: 1, currency:"USD"});
    const b = write("new.json", {id: 1});
    const findings = () => v.languages.getDiagnostics(a).filter(d => d.source === "DriftMap");
    async function verify() {
      for(let i=0; i<50 && !findings().length; i++) await new Promise(r => setTimeout(r,50));
      const [removed] = findings();
      assert.equal(removed?.severity, v.DiagnosticSeverity.Error);
      assert.equal(removed.range.start.line, 2);
    }
    await v.commands.executeCommand("driftmap.compare", a, b);
    await verify();
    log("Local comparison and removed field diagnostic on correct line passed");
    await v.window.showTextDocument(a);
    await v.commands.executeCommand("driftmap.save");
    const editor = await v.window.showTextDocument(b);
    await v.commands.executeCommand("driftmap.against");
    await verify();
    log("Saved baseline comparison passed");
    await editor.edit(builder => builder.insert(new v.Position(0,0), " "));
    await editor.document.save();
    for(let i=0; i<50 && findings().length; i++) await new Promise(r => setTimeout(r,50));
    assert.equal(findings().length,0);
    log("Edits invalidated diagnostics");
    await v.commands.executeCommand("workbench.action.closeAllEditors");
    log("PASS");
  } catch(e) {
    log("FAIL " + e.name + " " + e.message.slice(0,90));
    throw e;
  }
};
