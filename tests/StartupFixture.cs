using System;
using System.IO;
using System.Linq;
using Microsoft.Win32;

class StartupFixture {
    static void Require(bool value, string message) {
        if (!value) throw new Exception(message);
    }
    static Startup.Snapshot Scan(RegistryKey root,string folder) {
        var result=new Startup.Snapshot();
        Startup.ScanRegistry(result,root,root,false,false);
        Startup.ScanFolder(result,root,false,folder);
        return result;
    }
    static int Main(string[] args) {
        string tempKey=@"Software\PCGYM-Test-"+Guid.NewGuid().ToString("N");
        // All registration and approval keys in this test are children of an inert fixture key.
        using(var user=RegistryKey.OpenBaseKey(RegistryHive.CurrentUser,RegistryView.Registry64))
        try {
            using (var root=user.CreateSubKey(tempKey))
            using (var run=root.CreateSubKey(Startup.CurrentVersion+"Run"))
            using (var once=root.CreateSubKey(Startup.CurrentVersion+"RunOnce")) {
                const string name="예시 앱";
                run.SetValue(name,"%TEMP%\\example.exe",RegistryValueKind.ExpandString);
                once.SetValue(name,"one-time fixture");
                File.WriteAllText(Path.Combine(args[0],name),"inert fixture");
                var all=Scan(root,args[0]);
                var item=all.items.Single(i=>i.category=="Run");
                var folder=all.items.Single(i=>i.category=="StartupFolder");
                var one=all.items.Single(i=>i.category=="RunOnce");
                Require(item.enabled==true && folder.enabled==true && !one.canChange,"initial states");
                Startup.WriteSetting(root,item,false);
                var again=Scan(root,args[0]);
                Require(Startup.Select(again,item.id).enabled==false && Startup.Select(again,folder.id).enabled==true,"isolation");
                Require((string)run.GetValue(name,"",RegistryValueOptions.DoNotExpandEnvironmentNames)=="%TEMP%\\example.exe","original registration");
                Startup.WriteSetting(root,item,true);
                Startup.WriteSetting(root,folder,false);
                Require(Startup.Select(Scan(root,args[0]),item.id).enabled==true,"re-enabled");
                Require(Startup.Select(Scan(root,args[0]),folder.id).enabled==false && File.Exists(Path.Combine(args[0],name)),"folder disabled");
                Startup.WriteSetting(root,folder,true);
                using(var approval=root.OpenSubKey(Startup.CurrentVersion+@"Explorer\StartupApproved\Run",true)) {
                    byte[] bytes=new byte[12];bytes[0]=6;approval.SetValue(name,bytes);
                    Startup.WriteSetting(root,item,false);
                    var saved=(byte[])approval.GetValue(name);
                    Require(saved[0]==7 && BitConverter.ToInt64(saved,4)>0,"state family and disable time");
                    Startup.WriteSetting(root,item,true);
                    Require(((byte[])approval.GetValue(name)).SequenceEqual(bytes),"restored state family");
                    approval.SetValue(name,new byte[]{99});
                    Require(!Scan(root,args[0]).items.Single(i=>i.category=="Run").canChange,"unknown state");
                }
                run.SetValue(name,"different command");
                Require(!Scan(root,args[0]).items.Any(i=>i.id==item.id),"changed registration");
                Console.WriteLine("OK");
            }
        } finally { user.DeleteSubKeyTree(tempKey,false); }
        return 0;
    }
}
