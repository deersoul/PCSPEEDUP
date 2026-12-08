using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

public class TempEntry { public string path, id, stamp; public long size; }

internal static class TempFiles {
    static readonly HashSet<string> Extensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
        ".tmp", ".temp"
    };
    static string Root { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Temp"); } }
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern SafeFileHandle CreateFile(string path, uint access, uint share, IntPtr security, uint mode, uint flags, IntPtr template);
    [StructLayout(LayoutKind.Sequential)]
    struct FileInfoNative {
        public uint attrs, createdLow, createdHigh, accessLow, accessHigh, writeLow, writeHigh, volume,
            sizeHigh, sizeLow, links, indexHigh, indexLow;
    }
    [DllImport("kernel32.dll")] static extern bool GetFileInformationByHandle(SafeFileHandle file, out FileInfoNative info);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern uint GetFinalPathNameByHandle(SafeFileHandle file, StringBuilder path, uint size, uint flags);
    [DllImport("kernel32.dll")] static extern bool SetFileInformationByHandle(SafeFileHandle file, int kind, ref byte value, uint size);

    static TempEntry Inspect(SafeFileHandle handle, string path, string root, long cutoff) {
        FileInfoNative info;
        if (handle.IsInvalid || !GetFileInformationByHandle(handle,out info) ||
            (info.attrs & (uint)(FileAttributes.Directory|FileAttributes.ReparsePoint|FileAttributes.ReadOnly))!=0 ||
            (info.attrs & (uint)FileAttributes.Temporary)==0 || info.links!=1) return null;
        var final = new StringBuilder(32768);
        uint length=GetFinalPathNameByHandle(handle,final,(uint)final.Capacity,0);
        if (length==0 || length>=final.Capacity ||
            !final.ToString().Equals(@"\\?\"+path,StringComparison.OrdinalIgnoreCase) ||
            !path.StartsWith(root+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase) ||
            !Extensions.Contains(Path.GetExtension(path))) return null;
        long stamp=((long)info.writeHigh<<32)|info.writeLow;
        if (stamp>=cutoff) return null;
        return new TempEntry {path=path, stamp=stamp.ToString(), size=((long)info.sizeHigh<<32)|info.sizeLow,
            id=String.Format("{0:x}:{1:x}:{2:x}", info.volume,info.indexHigh,info.indexLow)};
    }
    internal static object Scan() { return ScanAt(Root); }
    internal static object ScanAt(string root) {
        var entries=new List<TempEntry>();
        var dirs=new Stack<string>(); dirs.Push(root);
        int skipped=0;
        bool limited=false;
        long cutoff=DateTime.UtcNow.AddDays(-7).ToFileTimeUtc();
        while (dirs.Count>0 && !limited) {
            string dir=dirs.Pop();
            try {
                if ((File.GetAttributes(dir)&FileAttributes.ReparsePoint)!=0) { skipped++; continue; }
                foreach (var item in new DirectoryInfo(dir).EnumerateFileSystemInfos()) {
                    string path=item.FullName;
                    try {
                        FileAttributes attrs=item.Attributes;
                        if ((attrs & FileAttributes.ReparsePoint)!=0) { skipped++; continue; }
                        if ((attrs & FileAttributes.Directory)!=0) { dirs.Push(path); continue; }
                        if ((attrs & FileAttributes.Temporary)==0 || !Extensions.Contains(Path.GetExtension(path)) ||
                            item.LastWriteTimeUtc.ToFileTimeUtc()>=cutoff) continue;
                        using (var handle=CreateFile(path,0x80,7,IntPtr.Zero,3,0x00200000,IntPtr.Zero)) {
                            var entry=Inspect(handle,path,root,cutoff);
                            if (entry==null) skipped++; else entries.Add(entry);
                        }
                        if (entries.Count>=20000) { limited=true; break; }
                    } catch (UnauthorizedAccessException) { skipped++; } catch (IOException) { skipped++; }
                }
            } catch (UnauthorizedAccessException) { skipped++; } catch (IOException) { skipped++; }
        }
        return new {root,entries,skipped,limited};
    }
    internal static object Clean(TempEntry[] entries) { return CleanAt(entries,Root); }
    internal static object CleanAt(TempEntry[] entries, string root) {
        int removed=0, skipped=0; long bytes=0;
        long cutoff=DateTime.UtcNow.AddDays(-7).ToFileTimeUtc();
        foreach (var entry in entries) {
            // Exclusively open the very file inspected. Recheck its resolved location and identity,
            // then delete through that same handle so rename/replacement races cannot redirect deletion.
            using (var handle=CreateFile(entry.path,0x10080,0,IntPtr.Zero,3,0x00200000,IntPtr.Zero)) {
                var current=Inspect(handle,entry.path,root,cutoff);
                byte delete=1;
                if (current!=null && current.id==entry.id && current.stamp==entry.stamp && current.size==entry.size &&
                    SetFileInformationByHandle(handle,4,ref delete,1)) { removed++; bytes+=current.size; }
                else skipped++;
            }
        }
        return new {removed,skipped,bytes};
    }
}
