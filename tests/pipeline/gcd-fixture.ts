import { DatabaseSync } from "node:sqlite";
/** Synthetic records with the upstream GCD SQLite table/column names. */
export function gcdFixture(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE stddata_country(id INTEGER PRIMARY KEY,code TEXT);
    INSERT INTO stddata_country VALUES(1,'us'),(2,'ca');
    CREATE TABLE stddata_language(id INTEGER PRIMARY KEY,code TEXT);
    INSERT INTO stddata_language VALUES(1,'en');
    CREATE TABLE gcd_publisher(id INTEGER PRIMARY KEY,name TEXT,country_id INTEGER,deleted INTEGER);
    INSERT INTO gcd_publisher VALUES(1,'Fixture Press',1,0),(2,'Fixture Canada',2,0);
    CREATE TABLE gcd_series(id INTEGER PRIMARY KEY,name TEXT,publisher_id INTEGER,country_id INTEGER,language_id INTEGER,year_began INTEGER,year_ended INTEGER,is_comics_publication INTEGER,deleted INTEGER);
    INSERT INTO gcd_series VALUES(10,'Fixture Comics',1,1,1,1940,1965,1,0),(20,'Fixture Foreign',2,2,1,1930,1940,1,0),(30,'Fixture Magazine',1,1,1,1940,1940,0,0);
    CREATE TABLE gcd_issue(id INTEGER PRIMARY KEY,series_id INTEGER,number TEXT,publication_date TEXT,on_sale_date TEXT,key_date TEXT,deleted INTEGER);
    INSERT INTO gcd_issue VALUES(100,10,'1','January 1940','1939-12-01','1940-01-00',0),(101,10,'2','February 1940','','1940-02-00',0),(102,10,'1A','January 1940','','1940-01-00',0),(103,10,'50','1964','','1964-01-00',0),(104,10,'?','','','',0),(105,10,'3','1940','','1941-01-00',0),(200,20,'1','1930','','1930-01-00',0),(300,30,'1','1940','','1940-01-00',0);
    CREATE TABLE gcd_story(id INTEGER PRIMARY KEY,issue_id INTEGER,title TEXT,feature TEXT,synopsis TEXT,page_count REAL,deleted INTEGER);
    INSERT INTO gcd_story VALUES(1000,100,'Fixture Story','Test Hero','Synthetic synopsis.',8,0),(1001,101,'Fixture Followup','Test Hero','',6,0),(1002,102,'Conflicting Fixture','Test Hero','',4,0),(1003,103,'Future Fixture','Future Hero','',8,0),(1004,100,'Deleted Fixture','','',2,1),(2000,200,'Foreign Fixture','Foreign Hero','',8,0),(3000,300,'Magazine Fixture','','',8,0);
    CREATE TABLE gcd_character(id INTEGER PRIMARY KEY,name TEXT,year_first_published INTEGER,deleted INTEGER);
    INSERT INTO gcd_character VALUES(1,'Test Hero',1940,0),(2,'Test Hero',1939,0),(3,'Foreign Hero',1930,0),(4,'Future Hero',1964,0),(5,'Deleted Hero',1940,1);
    CREATE TABLE gcd_character_name_detail(id INTEGER PRIMARY KEY,character_id INTEGER,name TEXT,deleted INTEGER);
    INSERT INTO gcd_character_name_detail VALUES(11,1,'Test Hero',0),(12,1,'Test Alias',0),(21,2,'Other Test Hero',0),(31,3,'Foreign Hero',0),(41,4,'Future Hero',0),(51,5,'Deleted Hero',0);
    CREATE TABLE gcd_story_character(id INTEGER PRIMARY KEY,story_id INTEGER,character_id INTEGER,deleted INTEGER);
    INSERT INTO gcd_story_character VALUES(1,1000,11,0),(2,1001,12,0),(3,1000,21,0),(4,1002,21,0),(5,2000,31,0),(6,1000,31,0),(7,1003,41,0),(8,1000,51,0),(9,1000,11,1);
    CREATE TABLE gcd_creator(id INTEGER PRIMARY KEY,gcd_official_name TEXT,deleted INTEGER);
    INSERT INTO gcd_creator VALUES(1,'Fixture Creator',0);
    CREATE TABLE gcd_creator_name_detail(id INTEGER PRIMARY KEY,creator_id INTEGER,name TEXT,deleted INTEGER);
    INSERT INTO gcd_creator_name_detail VALUES(11,1,'Fixture Pen Name',0);
    CREATE TABLE gcd_credit_type(id INTEGER PRIMARY KEY,name TEXT);
    INSERT INTO gcd_credit_type VALUES(1,'script');
    CREATE TABLE gcd_story_credit(id INTEGER PRIMARY KEY,story_id INTEGER,creator_id INTEGER,credit_type_id INTEGER,uncertain INTEGER,deleted INTEGER);
    INSERT INTO gcd_story_credit VALUES(1,1000,11,1,0,0),(2,1001,11,1,1,0),(3,1004,11,1,0,0);
  `);
  return db;
}
