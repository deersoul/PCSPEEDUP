using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Diagnostics;
using System.Collections.Generic;
using System.Web.Script.Serialization;

internal static class Program {
    internal static JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 32000000 };
    internal static void Emit(object value) { Console.WriteLine(Json.Serialize(value)); }

    static int Main(string[] args) {
        Console.OutputEncoding = new UTF8Encoding(false);
        Console.InputEncoding = new UTF8Encoding(false);
        try {
            switch (args[0]) {
                case "dev-list": Emit(Development.List(Int32.Parse(args[1]))); break;
                case "dev-close": Emit(Development.Close(Json.Deserialize<DevRequest>(Console.In.ReadToEnd()),Int32.Parse(args[1]))); break;
                case "startup": Emit(Startup.List()); break;
                case "startup-change":
                    if (args.Length!=3 || (args[2]!="on" && args[2]!="off")) return 2;
                    Emit(Startup.Change(args[1],args[2]=="on")); break;
                case "focus": Focus.Run(); break;
                case "ram-info": Emit(Ram.Info()); break;
                case "ram": Emit(Ram.Clean()); break;
                case "quick": Sensors.Measure(1); break;
                case "diagnose": Sensors.Measure(10); break;
                case "apps": Emit(AppWindows.List(Int32.Parse(args[1]))); break;
                case "close": Emit(AppWindows.Close(Json.Deserialize<WindowRef[]>(Console.In.ReadToEnd()), Int32.Parse(args[1]))); break;
                case "scan": Emit(TempFiles.Scan()); break;
                case "clean": Emit(TempFiles.Clean(Json.Deserialize<TempEntry[]>(Console.In.ReadToEnd()))); break;
                default: return 2;
            }
            return 0;
        } catch (Exception err) { Console.Error.WriteLine(err.Message); return 1; }
    }
}

public class WindowRef {
    public int pid;
    public string born;
    public string name;
    public string title;
    public long memory;
}

internal static class AppWindows {
    static readonly HashSet<string> protectedApps = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
        "explorer", "ShellExperienceHost", "StartMenuExperienceHost", "SearchHost", "ApplicationFrameHost",
        "Taskmgr", "TextInputHost", "SystemSettings", "LockApp", "WindowsTerminal", "conhost", "winlogon", "dwm"
    };
    static WindowRef Identify(Process p, int owner, int session) {
        if (p.Id == owner || p.SessionId != session || p.MainWindowHandle == IntPtr.Zero ||
            protectedApps.Contains(p.ProcessName) || String.IsNullOrWhiteSpace(p.MainWindowTitle)) return null;
        return new WindowRef {pid=p.Id, born=p.StartTime.ToUniversalTime().Ticks.ToString(),
            name=p.ProcessName, title=p.MainWindowTitle, memory=p.WorkingSet64};
    }
    internal static List<WindowRef> List(int owner) {
        var list = new List<WindowRef>();
        int session = Process.GetCurrentProcess().SessionId;
        foreach (var p in Process.GetProcesses()) using (p) {
            try { var app = Identify(p, owner, session); if (app != null) list.Add(app); }
            catch (System.ComponentModel.Win32Exception) {} catch (InvalidOperationException) {}
        }
        return list.OrderByDescending(x => x.memory).ToList();
    }
    internal static object Close(WindowRef[] apps, int owner) {
        long before = Sensors.Memory().available;
        var statuses = new List<object>();
        var pending = new List<KeyValuePair<Process, string>>();
        foreach (var item in apps) {
            Process p = null;
            try {
                p = Process.GetProcessById(item.pid);
                // Pin the process handle while checking its identity and posting WM_CLOSE.
                var handle = p.Handle;
                var live = Identify(p, owner, Process.GetCurrentProcess().SessionId);
                if (live != null && live.born == item.born && p.CloseMainWindow()) {
                    pending.Add(new KeyValuePair<Process,string>(p, item.name)); p = null; continue;
                }
            } catch (System.ComponentModel.Win32Exception) {} catch (InvalidOperationException) {} catch (ArgumentException) {}
            finally { if (p != null) p.Dispose(); }
            statuses.Add(new {name=item.name, status="skipped"});
        }
        var timer = Stopwatch.StartNew();
        foreach (var entry in pending) using (entry.Key) {
            bool closed = entry.Key.WaitForExit((int)Math.Max(0, 2500 - timer.ElapsedMilliseconds));
            statuses.Add(new {name=entry.Value, status=closed ? "closed" : "pending"});
        }
        return new {before, after=Sensors.Memory().available, statuses};
    }
}
