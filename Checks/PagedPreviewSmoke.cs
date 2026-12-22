using System;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;

internal static class PagedPreviewSmoke
{
    private static void Check(bool ok,string label)
    {
        if (!ok) throw new Exception(label);
    }
    [STAThread]
    private static void Main(string[] args)
    {
        try { Test(args); }
        catch(Exception e)
        {
            Console.Error.WriteLine(e.GetType().FullName+" "+e.Message+" "+e.StackTrace);
            Environment.ExitCode=2;
        }
    }

    private static void Test(string[] args)
    {
        string doc = Path.Combine(args[0],"sample.docx"), pdf = Path.Combine(args[0],"sample.pdf");
        var before = File.ReadAllBytes(doc);
        var html = Preview.ReadDocx(doc);
        var body = (string)html["html"];
        Check(body.Contains("src=\"data:image/png;base64,") && body.Contains("Testing again"),"missing DOCX image or text");
        Console.WriteLine("PASS DOCX text, image");
        for(int page=0;page<8;page++)
        {
            var data = Preview.ReadPaged(pdf,false,NoteFiles.Obj("page",page,"width",612)).GetAwaiter().GetResult();
            Check(Convert.ToInt32(data["pages"])==8 && Math.Abs(Convert.ToDouble(data["pageWidth"])/Convert.ToDouble(data["pageHeight"])-(page==3?680:410)/500.0)<.005,"page dimensions");
            Check(((string)data["dataUrl"]).StartsWith("data:image/png;base64,"),"rendering");
            File.WriteAllText(Path.Combine(args[0],"page"+page+".json"),new JavaScriptSerializer{MaxJsonLength=int.MaxValue}.Serialize(data));
        }
        Console.WriteLine("PASS PDF paging and dimensions");
        var slice = Preview.ReadPaged(pdf,false,NoteFiles.Obj("pdfStart",3,"pdfEnd",23)).GetAwaiter().GetResult();
        Check(Convert.FromBase64String((string)slice["chunk"]).SequenceEqual(File.ReadAllBytes(pdf).Skip(3).Take(20)),"outline range");
        Console.WriteLine("PASS PDF bytes");
        if(args.Length>1) {
            var word=Preview.ReadPaged(doc,true,NoteFiles.Obj("page",1,"width",500)).GetAwaiter().GetResult();
            Check(before.SequenceEqual(File.ReadAllBytes(doc)),"DOCX modified");
            Check(word.ContainsKey("wordPages") && Convert.ToInt32(word["pages"])==2,"Word export not available");
            Console.WriteLine("PASS Word 2 pages, unchanged DOCX");
        }
    }
}
