use std::io::{self, BufRead};
fn main() {
    for line in io::stdin().lock().lines() {
        match line {
            Ok(input) => println!("{}", proyecta_ensayo_web::execute(&input)),
            Err(_) => break,
        }
    }
}
