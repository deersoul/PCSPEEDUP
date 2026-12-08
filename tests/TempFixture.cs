using System;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;
class TempFixture {
    static string Make(string root,string name,bool temp,bool old) {
        string path=Path.Combine(root,name);
        File.WriteAllText(path,"test fixture");
        if(temp) File.SetAttributes(path,File.GetAttributes(path)|FileAttributes.Temporary);
        if(old) File.SetLastWriteTimeUtc(path,DateTime.UtcNow.AddDays(-9));
        return path;
    }
    class Snapshot { public TempEntry[] entries {get;set;} }
    class Result { public int removed {get;set;} public int skipped {get;set;} }
    static T ConvertTo<T>(object obj) {var json=new JavaScriptSerializer();return json.Deserialize<T>(json.Serialize(obj));}
    static int Main(string[] args) {
        string root=Path.Combine(args[0],"Temp");
        Directory.CreateDirectory(root);
        string deletable=Make(root,"old.tmp",true,true);
        string locked=Make(root,"locked.temp",true,true);
        string changed=Make(root,"changed.tmp",true,true);
        string recent=Make(root,"new.tmp",true,false);
        string log=Make(root,"old.log",true,true);
        string plain=Make(root,"regular.tmp",false,true);
        string external=Make(args[0],"outside.tmp",true,true);
        var scan=ConvertTo<Snapshot>(TempFiles.ScanAt(root));
        if(scan.entries.Length!=3) return 1;
        File.AppendAllText(changed,"edited");
        var other=new TempEntry {path=external};
        using(File.Open(locked,FileMode.Open,FileAccess.Read,FileShare.Read)) {
            var r=ConvertTo<Result>(TempFiles.CleanAt(scan.entries.Concat(new[]{other}).ToArray(),root));
            if(r.removed!=1 || r.skipped!=3) return 2;
        }
        if(File.Exists(deletable) || new[]{locked,changed,recent,plain,log,external}.Any(p=>!File.Exists(p))) return 3;
        if(ConvertTo<Result>(TempFiles.CleanAt(scan.entries,root)).removed!=1) return 4;
        Console.WriteLine("OK");return 0;
    }
}
