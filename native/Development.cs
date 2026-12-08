using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Diagnostics;
using System.Management;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Security.Cryptography;

public class DevItem : WindowRef {
    public string key, kind, hint;
    public bool sessionOnly;
}
public class DevRequest { public DevItem[] items; public bool forceServers; }

internal static class Development {
    static readonly HashSet<string> runtimes = Names("node java javaw python python3 pythonw dotnet deno bun ruby php");
    static readonly HashSet<string> browsers = Names("chrome msedge chromium brave");
    static HashSet<string> Names(string words) {
        return new HashSet<string>(words.Split(' '),StringComparer.OrdinalIgnoreCase);
    }
    [DllImport("shell32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CommandLineToArgvW(string cmd,out int argc);
    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr address);
    static string[] Arguments(string cmd) {
        int count;
        var ptr=CommandLineToArgvW(cmd,out count);
        if(ptr==IntPtr.Zero) return new string[0];
        try {
            return Enumerable.Range(1,Math.Max(0,count-1)).Select(i=>
                Marshal.PtrToStringUni(Marshal.ReadIntPtr(ptr,i*IntPtr.Size))).ToArray();
        } finally { LocalFree(ptr); }
    }
    internal static string Argument(string[] args,string name) {
        for(int i=0;i<args.Length;i++) {
            if(args[i]==name && i+1<args.Length) return args[i+1];
            if(args[i].StartsWith(name+"=",StringComparison.Ordinal)) return args[i].Substring(name.Length+1);
        }
        return null;
    }
    static string Hash(string value) {
        using(var sha=SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(value))).Replace("-","");
    }
    [DllImport("iphlpapi.dll")] static extern uint GetExtendedTcpTable(IntPtr table,ref int size,bool sort,int family,int kind,uint reserved);
    static Dictionary<int,SortedSet<int>> Listeners() {
        var map=new Dictionary<int,SortedSet<int>>();
        foreach(int family in new[]{2,23}) {
            int size=0; GetExtendedTcpTable(IntPtr.Zero,ref size,false,family,3,0);
            for(int attempt=0;size>=4 && size<=16000000 && attempt<3;attempt++) {
                int allocated=size;
                var buffer=Marshal.AllocHGlobal(allocated);
                try {
                    uint status=GetExtendedTcpTable(buffer,ref size,false,family,3,0);
                    if(status==122) continue;
                    if(status!=0) break;
                    int stride=family==2?24:56, offset=family==2?8:20;
                    int count=Math.Min(Marshal.ReadInt32(buffer),(allocated-4)/stride);
                    for(int i=0;i<count;i++) {
                        var row=IntPtr.Add(buffer,4+i*stride);
                        int pid=Marshal.ReadInt32(row,stride-4);
                        int port=Marshal.ReadByte(row,offset)*256+Marshal.ReadByte(row,offset+1);
                        SortedSet<int> ports;
                        if(!map.TryGetValue(pid,out ports)) map[pid]=ports=new SortedSet<int>();
                        ports.Add(port);
                    }
                    break;
                } finally { Marshal.FreeHGlobal(buffer); }
            }
        }
        return map;
    }
    static bool Absolute(string value) {
        return !String.IsNullOrEmpty(value) && (value.StartsWith(@"\\") ||
            (value.Length>=3 && Char.IsLetter(value[0]) && value[1]==':' && (value[2]=='\\'||value[2]=='/')));
    }
    static string AdbFor(string executable) {
        string[] roots={Environment.GetEnvironmentVariable("ANDROID_HOME"),Environment.GetEnvironmentVariable("ANDROID_SDK_ROOT"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),@"Android\Sdk")};
        foreach(var root in roots) {
            if(!Absolute(root)) continue;
            string emulator=Path.Combine(Path.GetFullPath(root),"emulator")+Path.DirectorySeparatorChar;
            string adb=Path.Combine(root,@"platform-tools\adb.exe");
            if(executable.StartsWith(emulator,StringComparison.OrdinalIgnoreCase) && File.Exists(adb)) return adb;
        }
        return null;
    }
    static string EmulatorCommand(string adb,int port,string command) {
        var info=new ProcessStartInfo(adb,"-H 127.0.0.1 -P 5037 -s emulator-"+port+" emu "+command) {
            UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true,
            WorkingDirectory=Path.GetDirectoryName(adb)
        };
        using(var child=Process.Start(info)) {
            var output=child.StandardOutput.ReadToEndAsync();
            var error=child.StandardError.ReadToEndAsync();
            if(!child.WaitForExit(4000)) {child.Kill();return "";}
            return child.ExitCode==0?output.Result.Trim():"";
        }
    }
    static bool StopEmulator(Process p,string avd) {
        string adb=AdbFor(p.MainModule.FileName);
        SortedSet<int> listen;
        if(adb==null || !Listeners().TryGetValue(p.Id,out listen)) return false;
        foreach(int port in listen.Where(n=>n>=5554 && n<=5682 && n%2==0)) {
            string name=EmulatorCommand(adb,port,"avd name").Split('\n')[0].Trim();
            if(name!=avd || p.HasExited) continue;
            var response=EmulatorCommand(adb,port,"kill");
            return p.HasExited || response.Contains("OK");
        }
        return false;
    }
    internal static List<DevItem> List(int owner) {
        var result=new List<DevItem>();
        int session=Process.GetCurrentProcess().SessionId;
        var windows=AppWindows.List(owner).ToDictionary(w=>w.pid);
        var ports=Listeners();
        string query="SELECT ProcessId,Name,ExecutablePath,CommandLine FROM Win32_Process WHERE SessionId="+session;
        using(var search=new ManagementObjectSearcher(query))
        using(var rows=search.Get()) foreach(ManagementObject row in rows) using(row) {
            int pid=Convert.ToInt32(row["ProcessId"]);
            string path=row["ExecutablePath"] as string, cmd=row["CommandLine"] as string;
            if(pid==owner || String.IsNullOrWhiteSpace(path) || String.IsNullOrWhiteSpace(cmd)) continue;
            string name=Path.GetFileNameWithoutExtension(path);
            WindowRef window; windows.TryGetValue(pid,out window);
            SortedSet<int> listen; ports.TryGetValue(pid,out listen);
            bool server=runtimes.Contains(name) && listen!=null;
            bool emulator=name.StartsWith("qemu-system-",StringComparison.OrdinalIgnoreCase) || name.Equals("emulator",StringComparison.OrdinalIgnoreCase);
            if(window==null && !server && !(emulator && listen!=null && AdbFor(path)!=null)) continue;
            string[] args=Arguments(cmd);
            string identity=cmd, kind="window", hint=window==null?"":window.title;
            bool sessionOnly=false;
            if(browsers.Contains(name)) {
                string profile=Argument(args,"--user-data-dir");
                if(window==null || !Absolute(profile) || Argument(args,"--type")!=null) continue;
                kind="browser"; identity=profile.ToUpperInvariant(); hint=profile;
            } else if(emulator) {
                string avd=Argument(args,"-avd") ?? args.FirstOrDefault(a=>a.StartsWith("@"));
                kind="emulator"; sessionOnly=String.IsNullOrWhiteSpace(avd);
                if(sessionOnly && window==null) continue;
                if(!sessionOnly) {identity=avd.TrimStart('@');hint=identity;}
            } else if(server) {
                kind=window==null?"server":"window";
                hint="TCP "+String.Join(", ",listen);
                identity=cmd+"\n"+listen.Min;
                sessionOnly=!args.Any(Absolute);
            } else {
                // Generic windows are tied to this running instance to avoid closing another project.
                sessionOnly=true;
            }
            try { using(var p=Process.GetProcessById(pid)) {
                if(p.SessionId!=session || !String.Equals(p.ProcessName,name,StringComparison.OrdinalIgnoreCase)) continue;
                string born=p.StartTime.ToUniversalTime().Ticks.ToString();
                if(window!=null && window.born!=born) continue;
                if(sessionOnly) identity+="\n"+pid+"/"+born;
                result.Add(new DevItem {pid=pid,born=born,name=name,title=window==null?name:window.title,
                    memory=p.WorkingSet64,key=Hash(kind+"\n"+path.ToUpperInvariant()+"\n"+identity),
                    kind=kind,hint=hint,sessionOnly=sessionOnly});
            }} catch(InvalidOperationException) {} catch(ArgumentException) {} catch(System.ComponentModel.Win32Exception) {}
        }
        return result.OrderBy(x=>x.name).ThenBy(x=>x.pid).ToList();
    }
    [DllImport("kernel32.dll")] static extern bool AttachConsole(uint pid);
    [DllImport("kernel32.dll")] static extern bool FreeConsole();
    [DllImport("kernel32.dll")] static extern uint GetConsoleProcessList([Out] uint[] ids,uint length);
    [DllImport("kernel32.dll")] static extern bool SetConsoleCtrlHandler(IntPtr handler,bool add);
    [DllImport("kernel32.dll")] static extern bool GenerateConsoleCtrlEvent(uint kind,uint group);
    static bool InterruptDedicatedConsole(int pid) {
        FreeConsole();
        if(!AttachConsole((uint)pid)) return false;
        try {
            var ids=new uint[4];
            uint count=GetConsoleProcessList(ids,(uint)ids.Length);
            uint self=(uint)Process.GetCurrentProcess().Id;
            if(count!=2 || !ids.Take(2).Contains(self) || !ids.Take(2).Contains((uint)pid)) return false;
            return SetConsoleCtrlHandler(IntPtr.Zero,true) && GenerateConsoleCtrlEvent(0,0);
        } finally { FreeConsole(); }
    }
    internal static object Close(DevRequest request,int owner) {
        var live=List(owner);
        var states=new List<object>();
        foreach(var target in request.items) {
            var item=live.FirstOrDefault(x=>x.pid==target.pid && x.key==target.key && x.born==target.born);
            string status="skipped";
            if(item!=null) try { using(var p=Process.GetProcessById(item.pid)) {
                var handle=p.Handle;
                if(p.StartTime.ToUniversalTime().Ticks.ToString()==item.born && p.SessionId==Process.GetCurrentProcess().SessionId) {
                    bool sent=false;
                    if(item.kind=="emulator" && p.MainWindowHandle==IntPtr.Zero) sent=StopEmulator(p,item.hint);
                    else if(item.kind!="server") sent=p.CloseMainWindow();
                    else if(InterruptDedicatedConsole(item.pid)) sent=true;
                    else if(request.forceServers) { p.Kill(); sent=true; }
                    else status="shared";
                    if(sent) status=p.WaitForExit(1200)?"closed":"pending";
                }
            }} catch(InvalidOperationException) {} catch(ArgumentException) {} catch(System.ComponentModel.Win32Exception) {}
            states.Add(new {name=target.name,pid=target.pid,status});
        }
        return states;
    }
}
