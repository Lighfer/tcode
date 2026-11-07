using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Automation.Text;
using System.Threading;
using System.Collections.Concurrent;
using System.Windows.Forms;
using System.IO;

public sealed class SelectionRequest {
  public int pid {get;set;}
  public long windowId {get;set;}
  public string reference {get;set;}
  public int start {get;set;}
  public int length {get;set;}
  public int parentPid {get;set;}
}

public static class SelectionBridge {
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd,uint flags);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd,StringBuilder name,int capacity);
  [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr SendMessageTimeout(IntPtr hwnd,uint msg,IntPtr w,IntPtr l,uint flags,uint timeout,out IntPtr result);
  [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true,EntryPoint="SendMessageTimeoutW")] static extern IntPtr GetSelection(IntPtr hwnd,uint msg,ref uint start,ref uint end,uint flags,uint timeout,out IntPtr result);
  const uint EM_SETSEL=0xB1,EM_GETSEL=0xB0;

  [STAThread]
  public static int Main(string[] arguments) {
    // 独立进程组没有控制台；直接使用 stdio 管道，不能设置依赖控制台句柄的编码属性。
    Console.SetIn(new StreamReader(Console.OpenStandardInput(),new UTF8Encoding(false,true),false));
    Console.SetOut(new StreamWriter(Console.OpenStandardOutput(),new UTF8Encoding(false)) {AutoFlush=true});
    if(arguments.Length==2&&arguments[0]=="--clipboard") return ClipboardBridge.Run(Int32.Parse(arguments[1],CultureInfo.InvariantCulture));
    var json=new JavaScriptSerializer();
    try {
      var request=json.Deserialize<SelectionRequest>(Console.In.ReadToEnd());
      if(request!=null&&request.parentPid>0) {
        // UI Automation 提供程序可能阻塞；父 helper 已退出时不能留下选择子进程。
        new Thread(delegate() {
          while(true) {try{if(System.Diagnostics.Process.GetProcessById(request.parentPid).HasExited)Environment.Exit(1);}catch{Environment.Exit(1);}Thread.Sleep(100);}
        }) {IsBackground=true}.Start();
      }
      int[] selected=Select(request);
      Console.Write(json.Serialize(new {ok=true,axError=(string)null,selectedRange=selected}));
      return 0;
    } catch (ElementNotAvailableException) {
      Console.Write(json.Serialize(new {ok=false,axError="element_unavailable"}));
    } catch (ArgumentException) {
      Console.Write(json.Serialize(new {ok=false,axError="invalid_text_range"}));
    } catch (Exception error) {
      // 只返回错误类别，控件文字与凭据不进入日志或错误信息。
      Console.Write(json.Serialize(new {ok=false,axError="action_unsupported",errorType=error.GetType().Name}));
    }
    return 0;
  }

  static int[] Select(SelectionRequest request) {
    if(request==null||request.pid<=0||request.windowId<=0||request.start<0||request.length<0) throw new ArgumentException();
    uint owner;
    var window=new IntPtr(request.windowId);
    GetWindowThreadProcessId(window,out owner);
    if(owner!=(uint)request.pid) throw new ElementNotAvailableException();
    var parts=(request.reference??"").Split(':');
    // 新版原生引用附带代际；完整引用已由 helper 对当前窗口树验证，这里只提取 UIA runtime ID。
    int generation;
    if((parts.Length!=3&&parts.Length!=5)||parts[0]!="rt"||parts[1]!=request.pid.ToString(CultureInfo.InvariantCulture)||
       (parts.Length==5&&(parts[3]!="generation"||!Int32.TryParse(parts[4],NumberStyles.None,CultureInfo.InvariantCulture,out generation)||generation<0))) throw new ElementNotAvailableException();
    var root=AutomationElement.FromHandle(window);
    var candidates=root.FindAll(TreeScope.Subtree,new PropertyCondition(AutomationElement.ProcessIdProperty,request.pid));
    AutomationElement element=null;
    foreach(AutomationElement candidate in candidates) {
      int[] id=candidate.GetRuntimeId();
      if(String.Join("-",Array.ConvertAll(id,x=>x.ToString(CultureInfo.InvariantCulture)))==parts[2]) {element=candidate;break;}
    }
    if(element==null) throw new ElementNotAvailableException();
    if(!element.Current.IsEnabled) throw new InvalidOperationException();
    object valuePattern;
    string value=null;
    if(element.TryGetCurrentPattern(ValuePattern.Pattern,out valuePattern)) value=((ValuePattern)valuePattern).Current.Value;
    object textPattern;
    TextPattern text=element.TryGetCurrentPattern(TextPattern.Pattern,out textPattern)?(TextPattern)textPattern:null;
    string document=text==null?null:text.DocumentRange.GetText(-1);
    if(value==null) value=document;
    if(value==null||request.start>value.Length||request.length>value.Length-request.start) throw new ArgumentException();
    ValidateBoundary(value,request.start);ValidateBoundary(value,request.start+request.length);
    // UI Automation 的 SetFocus 会激活并置前目标顶层窗口。后台窗口的选择不能因此抢走用户当前窗口，
    // 与随包文档“操作不会把窗口置前或抢走用户焦点”保持一致；只有目标窗口本来就在前台时才移动应用内焦点。
    // Edit 类控件的 EM_SETSEL 不依赖焦点；TextPattern 路径由下方的选区回读校验结果，不能确认时按失败返回。
    if(IsForegroundWindow(window)) element.SetFocus();
    int handle=element.Current.NativeWindowHandle;
    var className=new StringBuilder(256);
    if(handle!=0) GetClassName(new IntPtr(handle),className,className.Capacity);
    string controlClass=className.ToString();
    if(handle!=0&&(controlClass.Equals("Edit",StringComparison.OrdinalIgnoreCase)||controlClass.IndexOf("RichEdit",StringComparison.OrdinalIgnoreCase)>=0||controlClass.IndexOf("WindowsForms10.EDIT",StringComparison.OrdinalIgnoreCase)>=0)) {
      IntPtr outcome;
      if(SendMessageTimeout(new IntPtr(handle),EM_SETSEL,new IntPtr(request.start),new IntPtr(request.start+request.length),2,3000,out outcome)==IntPtr.Zero) throw new InvalidOperationException();
      uint selectedStart=0,selectedEnd=0;
      if(GetSelection(new IntPtr(handle),EM_GETSEL,ref selectedStart,ref selectedEnd,2,3000,out outcome)==IntPtr.Zero) throw new InvalidOperationException();
      if(selectedStart!=request.start||selectedEnd!=request.start+request.length) throw new InvalidOperationException();
      return new[]{(int)selectedStart,(int)(selectedEnd-selectedStart)};
    }
    if(text==null) throw new InvalidOperationException();
    int start=MapOffset(value,document,request.start),end=MapOffset(value,document,request.start+request.length);
    var startRange=Caret(text.DocumentRange,document,start);
    var endRange=Caret(text.DocumentRange,document,end);
    var selection=text.DocumentRange.Clone();
    selection.MoveEndpointByRange(TextPatternRangeEndpoint.Start,startRange,TextPatternRangeEndpoint.Start);
    selection.MoveEndpointByRange(TextPatternRangeEndpoint.End,endRange,TextPatternRangeEndpoint.End);
    selection.Select();
    var actual=text.GetSelection();
    if(actual.Length!=1||actual[0].CompareEndpoints(TextPatternRangeEndpoint.Start,selection,TextPatternRangeEndpoint.Start)!=0||actual[0].CompareEndpoints(TextPatternRangeEndpoint.End,selection,TextPatternRangeEndpoint.End)!=0) throw new InvalidOperationException();
    return new[]{request.start,request.length};
  }
  // GA_ROOTOWNER：前台窗口是目标窗口所属的弹出对话框或子窗口时，同样视为目标窗口已在前台。
  static bool IsForegroundWindow(IntPtr window) {
    const uint GA_ROOTOWNER=3;
    IntPtr foreground=GetForegroundWindow();
    if(foreground==IntPtr.Zero) return false;
    return GetAncestor(foreground,GA_ROOTOWNER)==GetAncestor(window,GA_ROOTOWNER);
  }
  static void ValidateBoundary(string value,int offset) {
    if(offset>0&&offset<value.Length&&Char.IsHighSurrogate(value[offset-1])&&Char.IsLowSurrogate(value[offset])) throw new ArgumentException();
  }
  static int MapOffset(string value,string document,int offset) {
    int i=0,j=0;
    while(i<offset) {
      if(j>=document.Length) throw new InvalidOperationException();
      if(value[i]==document[j]) {i++;j++;continue;}
      if(value[i]=='\n'&&document[j]=='\r'&&j+1<document.Length&&document[j+1]=='\n') {i++;j+=2;continue;}
      if(value[i]=='\r'&&i+1<value.Length&&value[i+1]=='\n'&&document[j]=='\n') {if(i+1==offset)throw new ArgumentException();i+=2;j++;continue;}
      throw new InvalidOperationException();
    }
    return j;
  }
  static TextPatternRange Caret(TextPatternRange document,string text,int offset) {
    var range=document.Clone();
    if(offset==0) {range.MoveEndpointByRange(TextPatternRangeEndpoint.End,range,TextPatternRangeEndpoint.Start);return range;}
    var prefix=document.FindText(text.Substring(0,offset),false,false);
    if(prefix==null||prefix.CompareEndpoints(TextPatternRangeEndpoint.Start,document,TextPatternRangeEndpoint.Start)!=0) throw new InvalidOperationException();
    range.MoveEndpointByRange(TextPatternRangeEndpoint.End,prefix,TextPatternRangeEndpoint.End);
    range.MoveEndpointByRange(TextPatternRangeEndpoint.Start,range,TextPatternRangeEndpoint.End);
    return range;
  }
}

public sealed class ClipboardCommand {
  public int id {get;set;}
  public string op {get;set;}
  public string text {get;set;}
  public string format {get;set;}
}

public sealed class ClipboardBridge : NativeWindow {
  [DllImport("user32.dll",SetLastError=true)] static extern bool OpenClipboard(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool CloseClipboard();
  [DllImport("user32.dll")] static extern bool EmptyClipboard();
  [DllImport("user32.dll")] static extern IntPtr SetClipboardData(uint format,IntPtr data);
  [DllImport("user32.dll")] static extern IntPtr GetClipboardOwner();
  [DllImport("user32.dll")] static extern uint EnumClipboardFormats(uint format);
  [DllImport("user32.dll")] static extern IntPtr GetClipboardData(uint format);
  [DllImport("user32.dll")] static extern IntPtr CopyImage(IntPtr image,uint type,int width,int height,uint flags);
  [DllImport("gdi32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CopyEnhMetaFile(IntPtr image,string file);
  [DllImport("gdi32.dll")] static extern bool DeleteEnhMetaFile(IntPtr image);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr image);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalAlloc(uint flags,UIntPtr bytes);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr data);
  [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr data);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalFree(IntPtr data);
  [DllImport("kernel32.dll")] static extern UIntPtr GlobalSize(IntPtr data);
  const uint UnicodeText=13;
  readonly JavaScriptSerializer json=new JavaScriptSerializer {MaxJsonLength=16*1024*1024};
  readonly BlockingCollection<ClipboardCommand> commands=new BlockingCollection<ClipboardCommand>(32);
  readonly int parentPid;
  string text;
  sealed class SavedFormat {public uint format;public IntPtr handle;public int kind;}
  readonly List<SavedFormat> previous=new List<SavedFormat>();
  bool borrowed,dispatched,ended;
  int reads,readsBeforeDispatch;
  int awaitingId;
  DateTime begunAt,deadline;

  ClipboardBridge(int parent) {
    parentPid=parent;
    CreateHandle(new CreateParams {Caption="TCode Clipboard",Parent=new IntPtr(-3)});
  }
  public static int Run(int parent) {
    var bridge=new ClipboardBridge(parent);
    var reader=new Thread(bridge.ReadCommands) {IsBackground=true};reader.Start();
    try {
      while(!bridge.ended) {
        Application.DoEvents();
        ClipboardCommand command;
        if(bridge.commands.TryTake(out command,10)) bridge.Execute(command);
        bridge.CheckAwait();
        if(!bridge.ParentAlive()) bridge.ended=true;
        if(bridge.borrowed&&DateTime.UtcNow-bridge.begunAt>TimeSpan.FromSeconds(15))bridge.ended=true;
      }
    } finally {try{bridge.Finish();}catch{}bridge.FreePrevious();bridge.DestroyHandle();}
    return 0;
  }
  void ReadCommands() {
    try {string line;while((line=Console.ReadLine())!=null) commands.Add(json.Deserialize<ClipboardCommand>(line));}
    catch {}
    finally {try{commands.Add(new ClipboardCommand {op="exit"});}catch{}}
  }
  bool ParentAlive() {try{return !System.Diagnostics.Process.GetProcessById(parentPid).HasExited;}catch{return false;}}
  void Reply(int id,object result) {Console.WriteLine(json.Serialize(new {id=id,result=result}));Console.Out.Flush();}
  void Execute(ClipboardCommand command) {
    try {
      if(command.op=="begin") {
        if(command.format!="text"||command.text==null||borrowed) throw new InvalidOperationException();
        CapturePrevious();text=command.text;begunAt=DateTime.UtcNow;
        if(!OpenClipboard(Handle)) throw new InvalidOperationException();
        try {if(!EmptyClipboard())throw new InvalidOperationException();borrowed=true;SetClipboardData(UnicodeText,IntPtr.Zero);}
        finally {CloseClipboard();}
        Reply(command.id,new {ok=true});
      } else if(command.op=="mark") {
        if(GetClipboardOwner()!=Handle)throw new InvalidOperationException();
        // 如果后台读取发生在派发前，重新注册延迟数据，使派发后的读取产生独立确认。
        if(readsBeforeDispatch>0) {
          if(!OpenClipboard(Handle))throw new InvalidOperationException();
          try {EmptyClipboard();SetClipboardData(UnicodeText,IntPtr.Zero);} finally {CloseClipboard();}
        }
        dispatched=true;Reply(command.id,new {ok=true});
      } else if(command.op=="await") {
        awaitingId=command.id;deadline=DateTime.UtcNow.AddSeconds(5);
      } else if(command.op=="finish") {
        bool restored=Finish();Reply(command.id,new {ok=true,restored=restored});ended=true;
      } else if(command.op=="exit") ended=true;
      else throw new InvalidOperationException();
    } catch(Exception error) {Reply(command.id,new {ok=false,error=error.GetType().Name});if(command.op=="begin")ended=true;}
  }
  void CapturePrevious() {
    if(!OpenClipboard(Handle))throw new InvalidOperationException();
    try {
      uint format=0;
      while((format=EnumClipboardFormats(format))!=0) {
        IntPtr source=GetClipboardData(format),copy;
        int kind=0;
        if(source==IntPtr.Zero)throw new InvalidOperationException();
        if(format==2||format==0x82){copy=CopyImage(source,0,0,0,0x2000);kind=1;}
        else if(format==14||format==0x8E){copy=CopyEnhMetaFile(source,null);kind=2;}
        else {
          // 只复制原始内存，不反序列化来自剪贴板的对象；不能完整保存的格式在借用前拒绝。
          if(format==3||format==9||format==0x80||format==0x83)throw new InvalidOperationException();
          ulong size=GlobalSize(source).ToUInt64();if(size==0||size>128*1024*1024)throw new InvalidOperationException();
          byte[] bytes=new byte[(int)size];IntPtr address=GlobalLock(source);
          if(address==IntPtr.Zero)throw new InvalidOperationException();
          try{Marshal.Copy(address,bytes,0,bytes.Length);}finally{GlobalUnlock(source);}
          copy=GlobalAlloc(0x0002|0x0040,new UIntPtr((uint)bytes.Length));
          if(copy==IntPtr.Zero)throw new InvalidOperationException();
          address=GlobalLock(copy);if(address==IntPtr.Zero){GlobalFree(copy);throw new InvalidOperationException();}
          try{Marshal.Copy(bytes,0,address,bytes.Length);}finally{GlobalUnlock(copy);}
        }
        if(copy==IntPtr.Zero)throw new InvalidOperationException();
        previous.Add(new SavedFormat {format=format,handle=copy,kind=kind});
      }
    } finally {CloseClipboard();}
  }
  void CheckAwait() {
    if(awaitingId==0)return;
    bool changed=GetClipboardOwner()!=Handle;
    // 读取确认后还需看到读取方关闭剪贴板；OpenClipboard 成功是收尾边界，不以固定 sleep 代替。
    bool readerClosed=false;
    if(reads>0&&!changed&&OpenClipboard(Handle)){CloseClipboard();readerClosed=true;}
    if(changed||readerClosed||DateTime.UtcNow>=deadline) {
      bool ok=!changed&&readerClosed;
      Reply(awaitingId,new {ok=ok,error=ok?null:changed?"pasteboard_changed_during_paste":"pasteboard_read_timed_out",reads=reads,readsBeforeDispatch=readsBeforeDispatch,holdMs=(int)(DateTime.UtcNow-begunAt).TotalMilliseconds});
      awaitingId=0;
    }
  }
  bool Finish() {
    if(!borrowed)return true;
    if(GetClipboardOwner()!=Handle){borrowed=false;return false;}
    DateTime closeDeadline=DateTime.UtcNow.AddSeconds(5);
    while(!OpenClipboard(Handle)) {
      if(GetClipboardOwner()!=Handle){borrowed=false;return false;}
      if(DateTime.UtcNow>=closeDeadline)throw new InvalidOperationException();
      Application.DoEvents();Thread.Sleep(10);
    }
    try {
      if(GetClipboardOwner()!=Handle){borrowed=false;return false;}
      if(!EmptyClipboard())throw new InvalidOperationException();
      foreach(var saved in previous) {
        if(SetClipboardData(saved.format,saved.handle)==IntPtr.Zero)throw new InvalidOperationException();
        saved.handle=IntPtr.Zero;
      }
      borrowed=false;return true;
    } finally {CloseClipboard();}
  }
  void FreePrevious() {foreach(var saved in previous){if(saved.handle==IntPtr.Zero)continue;if(saved.kind==1)DeleteObject(saved.handle);else if(saved.kind==2)DeleteEnhMetaFile(saved.handle);else GlobalFree(saved.handle);saved.handle=IntPtr.Zero;}}
  protected override void WndProc(ref Message message) {
    if(message.Msg==0x0305&&message.WParam.ToInt64()==UnicodeText) {
      byte[] bytes=Encoding.Unicode.GetBytes(text+"\0");
      IntPtr memory=GlobalAlloc(0x0002|0x0040,new UIntPtr((uint)bytes.Length));
      if(memory!=IntPtr.Zero) {
        IntPtr address=GlobalLock(memory);
        if(address!=IntPtr.Zero){Marshal.Copy(bytes,0,address,bytes.Length);GlobalUnlock(memory);}
        if(address==IntPtr.Zero||SetClipboardData(UnicodeText,memory)==IntPtr.Zero)GlobalFree(memory);
        else {if(dispatched)reads++;else readsBeforeDispatch++;}
      }
      message.Result=IntPtr.Zero;return;
    }
    base.WndProc(ref message);
  }
}
