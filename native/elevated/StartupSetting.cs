using System;
using System.Text.RegularExpressions;

internal static class StartupSetting {
    static int Main(string[] args) {
        if (args.Length!=2 || !Regex.IsMatch(args[0],@"\A[0-9A-F]{64}\z") ||
            (args[1]!="on" && args[1]!="off")) return 2;
        try { Startup.WriteMachine(args[0],args[1]=="on"); return 0; }
        catch (Exception) { return 1; }
    }
}
