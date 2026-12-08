using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Security;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32;

internal static class Startup {
    internal const string CurrentVersion = @"SOFTWARE\Microsoft\Windows\CurrentVersion\";
    const string Approval = CurrentVersion + @"Explorer\StartupApproved\";

    internal class Item {
        public string id, name, scope, source, state;
        public bool machine, canChange;
        public bool? enabled;
        internal string category, valueName;
    }
    internal class Snapshot {
        public List<Item> items = new List<Item>();
        public List<string> skipped = new List<string>();
    }
    static string Identifier(string source, string name, string identity) {
        using (var hash = SHA256.Create()) {
            return BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(
                source + "\0" + name + "\0" + identity))).Replace("-", "");
        }
    }
    internal static bool? Enabled(object setting) {
        if (setting == null) return true;
        var bytes = setting as byte[];
        if (bytes == null || bytes.Length != 12) return null;
        switch (BitConverter.ToUInt32(bytes, 0)) {
            case 2: case 6: return true;
            case 3: case 7: return false;
            default: return null;
        }
    }
    static object Read(RegistryKey key, string name) {
        return key == null ? null : key.GetValue(name, null, RegistryValueOptions.DoNotExpandEnvironmentNames);
    }
    static Item Describe(RegistryKey native, bool machine, string source, string category, string name, string identity) {
        var item = new Item { id=Identifier(source,name,identity), name=name.Length==0?"(기본값)":name,
            scope=machine?"모든 사용자":"현재 사용자", machine=machine, source=source, category=category, valueName=name };
        if (category == "RunOnce") { item.state="한 번 실행"; return item; }
        using (var approved = native.OpenSubKey(Approval+category)) {
            item.enabled=Enabled(Read(approved,name));
        }
        item.canChange=item.enabled.HasValue;
        item.state=!item.canChange?"상태 미확인":item.enabled.Value?"켜짐":"꺼짐";
        return item;
    }
    internal static void ScanRegistry(Snapshot result, RegistryKey native, RegistryKey root, bool machine, bool wow) {
        foreach (string category in new[]{"Run","RunOnce"}) {
            string source=(machine?"HKLM":"HKCU")+@"\Software\"+(wow?@"WOW6432Node\":"")+@"Microsoft\Windows\CurrentVersion\"+category;
            try {
                using (var key=root.OpenSubKey(CurrentVersion+category)) {
                    if (key==null) continue;
                    foreach (string name in key.GetValueNames()) {
                        string command=Read(key,name) as string;
                        if (!String.IsNullOrWhiteSpace(command))
                            result.items.Add(Describe(native,machine,source,wow && category=="Run"?"Run32":category,name,command));
                    }
                }
            } catch (UnauthorizedAccessException) { result.skipped.Add(source); }
            catch (SecurityException) { result.skipped.Add(source); }
            catch (IOException) { result.skipped.Add(source); }
        }
    }
    internal static void ScanFolder(Snapshot result, RegistryKey native, bool machine, string folder) {
        try {
            if (String.IsNullOrEmpty(folder) || !Directory.Exists(folder)) return;
            foreach (var file in new DirectoryInfo(folder).EnumerateFiles()) {
                if (file.Name.Equals("desktop.ini",StringComparison.OrdinalIgnoreCase)) continue;
                result.items.Add(Describe(native,machine,folder,"StartupFolder",file.Name,
                    file.Length+"/"+file.CreationTimeUtc.Ticks+"/"+file.LastWriteTimeUtc.Ticks));
            }
        } catch (UnauthorizedAccessException) { result.skipped.Add(folder); }
        catch (SecurityException) { result.skipped.Add(folder); }
        catch (IOException) { result.skipped.Add(folder); }
    }
    internal static Snapshot List(bool machineOnly=false) {
        var result=new Snapshot();
        foreach (bool machine in machineOnly?new[]{true}:new[]{false,true}) {
            var hive=machine?RegistryHive.LocalMachine:RegistryHive.CurrentUser;
            using (var native=RegistryKey.OpenBaseKey(hive,RegistryView.Registry64)) {
                ScanRegistry(result,native,native,machine,false);
                if (machine) using (var wow=RegistryKey.OpenBaseKey(hive,RegistryView.Registry32))
                    ScanRegistry(result,native,wow,true,true);
                ScanFolder(result,native,machine,Environment.GetFolderPath(machine?
                    Environment.SpecialFolder.CommonStartup:Environment.SpecialFolder.Startup));
            }
        }
        result.items=result.items.OrderBy(i=>i.name,StringComparer.CurrentCultureIgnoreCase).ToList();
        return result;
    }
    internal static Item Select(Snapshot snapshot,string id) {
        var match=snapshot.items.SingleOrDefault(i=>i.id==id);
        if (match==null || !match.canChange)
            throw new InvalidOperationException("항목이 변경되었거나 설정할 수 없습니다. 목록을 다시 확인해 주세요.");
        return match;
    }
    internal static void WriteSetting(RegistryKey native,Item current,bool enabled) {
        if (!current.canChange || !(new[]{"Run","Run32","StartupFolder"}).Contains(current.category))
            throw new InvalidOperationException("변경할 수 없는 시작 항목입니다.");
        using (var key=native.CreateSubKey(Approval+current.category)) {
            object previous=Read(key,current.valueName);
            bool? actual=Enabled(previous);
            if (!actual.HasValue) throw new InvalidOperationException("Windows 설정 형식을 확인할 수 없습니다.");
            if (actual.Value==enabled) return;
            var bytes=previous==null?new byte[12]:(byte[])((byte[])previous).Clone();
            uint family=previous==null?2u:BitConverter.ToUInt32(bytes,0)&~1u;
            BitConverter.GetBytes(family+(enabled?0u:1u)).CopyTo(bytes,0);
            BitConverter.GetBytes(enabled?0L:DateTime.UtcNow.ToFileTimeUtc()).CopyTo(bytes,4);
            key.SetValue(current.valueName,bytes,RegistryValueKind.Binary);
            if (Enabled(Read(key,current.valueName))!=enabled)
                throw new IOException("Windows에서 설정 변경을 확인할 수 없습니다.");
        }
    }
    internal static void WriteMachine(string id,bool enabled) {
        var current=Select(List(true),id);
        using (var root=RegistryKey.OpenBaseKey(RegistryHive.LocalMachine,RegistryView.Registry64))
            WriteSetting(root,current,enabled);
    }
    internal static object Change(string id,bool enabled) {
        var item=Select(List(),id);
        if (item.enabled==enabled) return new {cancelled=false};
        if (item.machine) {
            var info=new ProcessStartInfo(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"StartupSetting.exe"),
                item.id+" "+(enabled?"on":"off")) {UseShellExecute=true, Verb="runas",
                WorkingDirectory=Environment.SystemDirectory,WindowStyle=ProcessWindowStyle.Hidden};
            try {
                using (var p=Process.Start(info)) {
                    p.WaitForExit();
                    if (p.ExitCode!=0) throw new InvalidOperationException("모든 사용자 설정을 변경하지 못했습니다. 등록 상태와 권한을 확인해 주세요.");
                }
            } catch (Win32Exception e) {
                if (e.NativeErrorCode==1223) return new {cancelled=true};
                throw;
            }
        } else using (var root=RegistryKey.OpenBaseKey(RegistryHive.CurrentUser,RegistryView.Registry64)) {
            WriteSetting(root,item,enabled);
        }
        return new {cancelled=false};
    }
}
