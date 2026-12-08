using System;
using System.IO;
using System.Diagnostics;
using System.Threading;
// This binary is named OneDrive.exe only in the disposable test directory.
// Supply just our own child to Focus so real desktop apps cannot be changed by the test.
class FocusFixture {
    class StopSignal : TextReader {
        internal Process child;
        internal bool observed;
        public override string ReadLine() {
            child.Refresh();
            observed=child.PriorityClass==ProcessPriorityClass.BelowNormal;
            return null;
        }
    }
    static int Main(string[] args) {
        if(args.Length>0) {Thread.Sleep(20000);return 0;}
        string program=Process.GetCurrentProcess().MainModule.FileName;
        using(var child=Process.Start(new ProcessStartInfo(program,"--idle") {UseShellExecute=false,CreateNoWindow=true})) {
            try {
                child.PriorityClass=ProcessPriorityClass.Normal;
                var signal=new StopSignal {child=child};Console.SetIn(signal);
                Focus.Run(new[]{Process.GetProcessById(child.Id)});
                child.Refresh();
                return signal.observed && child.PriorityClass==ProcessPriorityClass.Normal ? 0 : 1;
            } finally {if(!child.HasExited) child.Kill();child.WaitForExit();}
        }
    }
}
