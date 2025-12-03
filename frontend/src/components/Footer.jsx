export default function Footer(){
  return (
    <footer className="footer">
      <div className="container" style={{display:"flex", justifyContent:"space-between", alignItems:"center"}}>
        <div>© {new Date().getFullYear()} WhatsPlatinum</div>
        <div style={{fontSize:12}}>Hecho con ❤️ para automatizar con cuidado</div>
      </div>
    </footer>
  )
}
