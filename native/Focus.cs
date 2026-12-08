using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Linq;
using System.Threading.Tasks;

internal static class Focus {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out int pid);
    static readonly HashSet<string> syncClients = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
        "OneDrive", "Dropbox", "GoogleDriveFS"
    };
    internal static void Run() {
        Run(Process.GetProcesses());
    }
    internal static void Run(IEnumerable<Process> candidates) {
        var changed = new List<Process>();
        var names = new List<string>();
        var failures = new List<string>();
        int session=Process.GetCurrentProcess().SessionId, foreground;
        GetWindowThreadProcessId(GetForegroundWindow(),out foreground);
        try {
            foreach (var p in candidates) {
                bool keep=false;
                try {
                    if (!syncClients.Contains(p.ProcessName) || p.Id==foreground || p.SessionId!=session ||
                        p.MainWindowHandle!=IntPtr.Zero || p.PriorityClass!=ProcessPriorityClass.Normal) continue;
                    var handle=p.Handle;
                    string name=p.ProcessName;
                    p.PriorityClass=ProcessPriorityClass.BelowNormal;
                    changed.Add(p); names.Add(name); keep=true;
                } catch (InvalidOperationException) {} catch (System.ComponentModel.Win32Exception) {}
                finally { if (!keep) p.Dispose(); }
            }
            Program.Emit(new {kind="started", names=names.Distinct().ToArray()});
            if (changed.Count>0) Task.Factory.StartNew(()=>Console.In.ReadLine()).Wait(TimeSpan.FromMinutes(10));
        } finally {
            foreach (var p in changed) using(p) {
                try {
                    if (!p.HasExited && p.PriorityClass==ProcessPriorityClass.BelowNormal) p.PriorityClass=ProcessPriorityClass.Normal;
                } catch (InvalidOperationException) {} catch (System.ComponentModel.Win32Exception) {failures.Add(p.Id.ToString());}
            }
        }
        Program.Emit(new {kind="ended", failures});
    }
}
