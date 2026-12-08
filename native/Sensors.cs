using System;
using System.Diagnostics;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;

internal static class Sensors {
    [StructLayout(LayoutKind.Sequential)]
    internal class MemInfo {
        internal uint length=64, load;
        internal long total, available, totalPage, availPage, totalVirtual, availVirtual, extended;
    }
    [DllImport("kernel32.dll")] static extern bool GlobalMemoryStatusEx([In,Out] MemInfo info);
    [DllImport("kernel32.dll")] static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
    internal static MemInfo Memory() {
        var m = new MemInfo();
        if (!GlobalMemoryStatusEx(m)) throw new InvalidOperationException("Memory counter unavailable");
        return m;
    }
    static long[] CpuTimes() {
        long idle, kernel, user;
        if (!GetSystemTimes(out idle, out kernel, out user)) throw new InvalidOperationException("CPU counter unavailable");
        return new long[] { idle, kernel + user };
    }
    // Windows x64 SYSTEM_PROCESS_INFORMATION with its thread array and disk accounting extension.
    // Read only within each returned record. File-system disk accounting excludes socket/pipe I/O.
    [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int kind, IntPtr buffer, int size, out int used);
    class Proc { internal string name, key; internal long cpu, disk, memory; }
    static Dictionary<string,Proc> Processes() {
        var result = new Dictionary<string,Proc>();
        int size = 1024 * 1024;
        while (size <= 128 * 1024 * 1024) {
            IntPtr buffer = Marshal.AllocHGlobal(size);
            try {
                int used;
                int status = NtQuerySystemInformation(5, buffer, size, out used);
                if (status == unchecked((int)0xc0000004)) { size = Math.Max(used + 65536, size * 2); continue; }
                if (status != 0 || used > size) break;
                for (int pos=0; pos <= used - 256;) {
                    IntPtr p = IntPtr.Add(buffer, pos);
                    int next = Marshal.ReadInt32(p), span = next == 0 ? used-pos : next;
                    if (span < 256 || span > used-pos) break;
                    long pid = Marshal.ReadInt64(p, 80);
                    int len = (ushort)Marshal.ReadInt16(p, 56);
                    long namePtr = Marshal.ReadInt64(p, 64);
                    long nameOffset = namePtr - p.ToInt64();
                    if (pid != 0 && len > 0 && nameOffset >= 256 && nameOffset <= span-len) {
                        string name = Marshal.PtrToStringUni(new IntPtr(namePtr), len/2);
                        string key = pid + "/" + Marshal.ReadInt64(p,32);
                        long ext = 256L + 80L * Marshal.ReadInt32(p,4);
                        long disk = -1;
                        if (ext >= 256 && ext + 40 <= nameOffset) {
                            long r = Marshal.ReadInt64(p,(int)ext), w = Marshal.ReadInt64(p,(int)ext+8);
                            if (r >= 0 && w >= 0 && r <= Int64.MaxValue-w) disk = r+w;
                        }
                        result[key] = new Proc {name=name, key=key, cpu=Marshal.ReadInt64(p,40)+Marshal.ReadInt64(p,48),
                            memory=Math.Max(0,Marshal.ReadInt64(p,8)), disk=disk};
                    }
                    if (next == 0) break;
                    pos += next;
                }
                break;
            } finally { Marshal.FreeHGlobal(buffer); }
        }
        return result;
    }
    class AppTotals { public string name; public long memory; public double cpu, disk; }
    internal static void Measure(int seconds) {
        using (var disks = new DiskActivity()) {
            disks.Read();
            var cpu = CpuTimes();
            var previous = seconds > 1 ? Processes() : new Dictionary<string,Proc>();
            var totals = new Dictionary<string,AppTotals>(StringComparer.OrdinalIgnoreCase);
            var watch = Stopwatch.StartNew();
            bool diskCounters = false;
            for (int i=1; i<=seconds; i++) {
                Thread.Sleep((int)Math.Max(0, i*1000 - watch.ElapsedMilliseconds));
                var next = CpuTimes(); var m = Memory(); var disk = disks.Read();
                long elapsed = next[1]-cpu[1];
                double? load = elapsed > 0 ? (double?)Math.Max(0,Math.Min(100,100.0*(elapsed-next[0]+cpu[0])/elapsed)) : null;
                Program.Emit(new {kind="sample", i, cpu=load, disk, total=m.total, available=m.available});
                cpu = next;
                if (seconds == 1) continue;
                var current = Processes();
                foreach (var a in totals.Values) a.memory=0;
                foreach (var p in current.Values) {
                    AppTotals a; Proc prev;
                    if (!totals.TryGetValue(p.name,out a)) totals[p.name] = a = new AppTotals {name=p.name};
                    a.memory += p.memory;
                    if (!previous.TryGetValue(p.key,out prev)) continue;
                    a.cpu += Math.Max(0,p.cpu-prev.cpu);
                    if (p.disk > 0) diskCounters = true;
                    if (prev.disk >= 0 && p.disk >= prev.disk) a.disk += p.disk-prev.disk;
                }
                previous=current;
            }
            double duration = watch.Elapsed.TotalSeconds;
            foreach (var a in totals.Values) {
                a.cpu = Math.Min(100, a.cpu/(duration*10000000*Environment.ProcessorCount)*100);
                a.disk /= duration;
            }
            Program.Emit(new {kind="done", apps=totals.Values, diskCounters});
        }
    }
}

// Use the busiest physical drive so an idle second drive cannot hide a saturated one.
internal class DiskActivity : IDisposable {
    [DllImport("pdh.dll",CharSet=CharSet.Unicode)] static extern uint PdhOpenQuery(string src, IntPtr data, out IntPtr query);
    [DllImport("pdh.dll",CharSet=CharSet.Unicode)] static extern uint PdhAddEnglishCounter(IntPtr q, string path, IntPtr data, out IntPtr counter);
    [DllImport("pdh.dll")] static extern uint PdhCollectQueryData(IntPtr q);
    [DllImport("pdh.dll",CharSet=CharSet.Unicode)] static extern uint PdhGetFormattedCounterArray(IntPtr c, uint format, ref uint bytes, out uint count, IntPtr buffer);
    [DllImport("pdh.dll")] static extern uint PdhCloseQuery(IntPtr q);
    IntPtr query, counter;
    internal DiskActivity() {
        if (PdhOpenQuery(null, IntPtr.Zero, out query) == 0)
            PdhAddEnglishCounter(query, @"\PhysicalDisk(*)\% Idle Time", IntPtr.Zero, out counter);
    }
    internal double? Read() {
        if (counter == IntPtr.Zero || PdhCollectQueryData(query) != 0) return null;
        uint bytes=0, count;
        PdhGetFormattedCounterArray(counter,0x200,ref bytes,out count,IntPtr.Zero);
        if (bytes == 0 || bytes > 1048576) return null;
        IntPtr buffer=Marshal.AllocHGlobal((int)bytes);
        try {
            if (PdhGetFormattedCounterArray(counter,0x200,ref bytes,out count,buffer)!=0) return null;
            double? busiest=null;
            for (int i=0; i<count && (i+1)*24<=bytes; i++) {
                var row=IntPtr.Add(buffer,i*24);
                if (Marshal.ReadInt32(row,8)>1 || Marshal.PtrToStringUni(Marshal.ReadIntPtr(row))=="_Total") continue;
                double idle=BitConverter.Int64BitsToDouble(Marshal.ReadInt64(row,16));
                if (!Double.IsNaN(idle) && !Double.IsInfinity(idle)) busiest=Math.Max(busiest ?? 0,Math.Min(100,Math.Max(0,100-idle)));
            }
            return busiest;
        } finally { Marshal.FreeHGlobal(buffer); }
    }
    public void Dispose() { if (query!=IntPtr.Zero) PdhCloseQuery(query); }
}
