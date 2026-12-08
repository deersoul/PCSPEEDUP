using System;
using System.Runtime.InteropServices;

// The elevated executable accepts no commands, paths, process IDs or input.
internal static class RamCache {
    [StructLayout(LayoutKind.Sequential)]
    struct Privilege { public uint Count, Low; public int High; public uint Attributes; }
    [StructLayout(LayoutKind.Sequential)]
    struct Luid { public uint Low; public int High; }
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr p, uint access, out IntPtr token);
    [DllImport("advapi32.dll",CharSet=CharSet.Unicode)] static extern bool LookupPrivilegeValue(string system,string name,out Luid luid);
    [DllImport("advapi32.dll",SetLastError=true)] static extern bool AdjustTokenPrivileges(IntPtr token,bool disable,ref Privilege priv,int length,IntPtr previous,IntPtr returned);
    [DllImport("ntdll.dll")] static extern int NtSetSystemInformation(int kind,ref int value,int size);
    static int Main() {
        IntPtr token;
        if (!OpenProcessToken(GetCurrentProcess(),0x28,out token)) return 1;
        try {
            Luid luid;
            if (!LookupPrivilegeValue(null,"SeProfileSingleProcessPrivilege",out luid)) return 2;
            var privilege = new Privilege {Count=1,Low=luid.Low,High=luid.High,Attributes=2};
            if (!AdjustTokenPrivileges(token,false,ref privilege,0,IntPtr.Zero,IntPtr.Zero) || Marshal.GetLastWin32Error()!=0) return 3;
            int purgeLowPriorityStandbyList=5;
            return NtSetSystemInformation(80,ref purgeLowPriorityStandbyList,4)==0 ? 0 : 4;
        } finally { CloseHandle(token); }
    }
}
