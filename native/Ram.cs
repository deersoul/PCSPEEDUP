using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;

internal static class Ram {
    [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int kind, [Out] long[] buffer, int length, out int used);
    internal class Reading { public long cache, available; }
    internal static Reading Info() {
        var pages = new long[22];
        int used;
        if (NtQuerySystemInformation(80,pages,pages.Length*8,out used)!=0 || used<48)
            throw new InvalidOperationException("Windows 대기 캐시 측정값을 읽을 수 없습니다.");
        return new Reading {cache=checked(pages[5]*Environment.SystemPageSize), available=Sensors.Memory().available};
    }
    internal static object Clean() {
        var before=Info();
        if (before.cache==0) return new {status="empty",before,after=before};
        var program=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"RamCache.exe");
        var info=new ProcessStartInfo(program) { UseShellExecute=true, Verb="runas",
            WorkingDirectory=Environment.SystemDirectory, WindowStyle=ProcessWindowStyle.Hidden };
        try {
            using (var child=Process.Start(info)) {
                child.WaitForExit();
                if (child.ExitCode!=0) throw new InvalidOperationException("Windows가 대기 캐시 정리를 허용하지 않았습니다.");
            }
        } catch (Win32Exception e) {
            if (e.NativeErrorCode==1223) return new {status="cancelled",before,after=before};
            throw;
        }
        return new {status="done",before,after=Info()};
    }
}
