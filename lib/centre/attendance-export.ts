import { sheetsBlob } from "./export";
export function attendanceWorkbook(rows:string[][],head=["Date","Student","ID","Grade","Status","Remarks"]){
  return sheetsBlob([{name:"Attendance",rows:[head,...rows]}]);
}
